import { HttpException, HttpStatus } from '@nestjs/common';
import { DbService } from '../db/db.service';
import { CrmAuthUser } from './visibility.util';

let usageTableReady = false;
let textAiLock: Promise<void> = Promise.resolve();

async function withTextAiLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = textAiLock;
  let releaseLock!: () => void;
  textAiLock = new Promise<void>((resolve) => {
    releaseLock = resolve;
  });
  await prev;
  try {
    return await fn();
  } finally {
    releaseLock();
  }
}

async function ensureAiUsageTable(db: DbService) {
  if (usageTableReady) return;
  await db.execute(
    `CREATE TABLE IF NOT EXISTS crm_ai_usage_logs (
       id INT AUTO_INCREMENT PRIMARY KEY,
       user_id INT NOT NULL,
       feature VARCHAR(40) NOT NULL,
       cache_key VARCHAR(180) NULL,
       created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
       INDEX idx_ai_usage_user_feat (user_id, feature, created_at),
       INDEX idx_ai_usage_feat_dt (feature, created_at)
     )`,
  );
  usageTableReady = true;
}

/**
 * Reserves a daily non-image AI quota slot in `crm_ai_usage_logs` before
 * calling Gemini. Call `release()` in `catch` if the upstream AI request fails
 * so failed calls do not consume the user's daily allowance.
 */
export async function reserveDailyTextAiQuota(
  db: DbService,
  user: CrmAuthUser,
  feature: string,
  cacheKey?: string | null,
): Promise<{ release: () => Promise<void> }> {
  await ensureAiUsageTable(db);

  const isAdmin = user?.role === 'SUPER_ADMIN' || user?.role === 'DIVISION_ADMIN';
  const userLimit = isAdmin ? 60 : 40;
  const orgLimit = 200;

  const reservationId = await withTextAiLock(async () => {
    const [userRows, orgRows] = await Promise.all([
      db.query<any[]>(
        `SELECT COUNT(*) AS cnt FROM crm_ai_usage_logs
         WHERE user_id = ? AND feature <> 'GREETING_CARD' AND created_at >= CURDATE()`,
        [user.id],
      ),
      db.query<any[]>(
        `SELECT COUNT(*) AS cnt FROM crm_ai_usage_logs
         WHERE feature <> 'GREETING_CARD' AND created_at >= CURDATE()`,
      ),
    ]);

    const userUsed = Number(userRows?.[0]?.cnt || 0);
    const orgUsed = Number(orgRows?.[0]?.cnt || 0);

    if (orgUsed >= orgLimit) {
      throw new HttpException(
        `Daily organization AI text limit reached (${orgLimit}/${orgLimit} calls used today). Please try again tomorrow.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (userUsed >= userLimit) {
      throw new HttpException(
        `Your daily AI text limit is reached (${userLimit}/${userLimit} calls used today). Please try again tomorrow.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const res: any = await db.execute(
      `INSERT INTO crm_ai_usage_logs (user_id, feature, cache_key) VALUES (?, ?, ?)`,
      [user.id, feature.slice(0, 40), cacheKey ? cacheKey.slice(0, 180) : null],
    );
    return Number(res?.insertId || 0);
  });

  return {
    release: async () => {
      if (reservationId > 0) {
        await db.execute(`DELETE FROM crm_ai_usage_logs WHERE id = ?`, [reservationId]).catch(() => {});
      }
    },
  };
}
