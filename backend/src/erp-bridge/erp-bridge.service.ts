import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { signHmacRequest } from '../common/crypto.util';
import { DbService } from '../db/db.service';

@Injectable()
export class ErpBridgeService {
  constructor(
    private readonly config: ConfigService,
    private readonly db: DbService,
  ) {}

  getStatus() {
    const erpUrl = this.config.get<string>('ERP_API_URL', 'https://api.earthfoam.lk');
    const apiKey = this.config.get<string>('ERP_BRIDGE_API_KEY', '');
    const hmacSecret = this.config.get<string>('ERP_BRIDGE_HMAC_SECRET', '');
    return {
      erpApiUrl: erpUrl,
      apiKeyConfigured: Boolean(apiKey),
      apiKeyPreview: apiKey ? `${apiKey.slice(0, 8)}...${apiKey.slice(-4)}` : null,
      hmacEnabled: Boolean(hmacSecret),
      signingScheme: 'HMAC-SHA256 (X-CRM-API-Key + X-CRM-Timestamp + X-CRM-Signature)',
    };
  }

  buildSignedHeaders(method: string, path: string, body?: unknown): Record<string, string> {
    const apiKey = this.config.get<string>('ERP_BRIDGE_API_KEY', '');
    const hmacSecret = this.config.get<string>('ERP_BRIDGE_HMAC_SECRET', '');
    const timestamp = String(Date.now());
    const bodyString = body ? JSON.stringify(body) : '';
    const signature = signHmacRequest(hmacSecret, method, path, timestamp, bodyString);
    return {
      'Content-Type': 'application/json',
      'X-CRM-API-Key': apiKey,
      'X-CRM-Timestamp': timestamp,
      'X-CRM-Signature': signature,
    };
  }

  private async callErp<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const erpUrl = this.config.get<string>('ERP_API_URL', 'https://api.earthfoam.lk').replace(/\/$/, '');
    const headers = this.buildSignedHeaders(method, path, body);
    const res = await fetch(`${erpUrl}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`ERP API ${res.status}: ${txt.slice(0, 200)}`);
    }
    return res.json() as Promise<T>;
  }

  async getCompanyErpSnapshot(erpCompanyId: number, erpCustomerId: number | null) {
    if (!erpCustomerId) {
      return { linked: false, customer: null, samples: [] };
    }

    try {
      return await this.callErp<any>(
        'GET',
        `/crm-bridge/customers/${erpCustomerId}/snapshot?companyId=${erpCompanyId}`,
      );
    } catch {
      const useLocalFallback = this.config.get<string>('ERP_LOCAL_DB_FALLBACK', 'false') === 'true';
      if (!useLocalFallback) {
        return {
          linked: true,
          erpCustomerId,
          erpCompanyId,
          customer: null,
          samples: [],
          note: 'Remote ERP API unreachable.',
        };
      }
    }

    try {
      const [cust] = await this.db.query<any[]>(
        `SELECT id, cscode, custSup, name, creditlimit, inscover, paydays, repid
         FROM hexsys.custsup
         WHERE companyId = ? AND id = ?
         LIMIT 1`,
        [erpCompanyId, erpCustomerId],
      );

      const samples = await this.db.query<any[]>(
        `SELECT id, ordernum, status, DATE_FORMAT(date, '%Y-%m-%d') AS date,
                DATE_FORMAT(requiredDate, '%Y-%m-%d') AS requiredDate,
                DATE_FORMAT(dispdate, '%Y-%m-%d') AS dispdate,
                dispnum, dispby, remark
         FROM hexsys.samplehd
         WHERE companyid = ? AND customerId = ?
         ORDER BY id DESC
         LIMIT 20`,
        [erpCompanyId, erpCustomerId],
      );

      return {
        linked: true,
        erpCustomerId,
        erpCompanyId,
        customer: cust || null,
        samples: samples || [],
      };
    } catch {
      return { linked: true, erpCustomerId, erpCompanyId, customer: null, samples: [] };
    }
  }

  async fetchErpCustomers(erpCompanyId: number): Promise<any[]> {
    try {
      return await this.callErp<any[]>('GET', `/crm-bridge/customers?companyId=${erpCompanyId}`);
    } catch (err) {
      const useLocalFallback = this.config.get<string>('ERP_LOCAL_DB_FALLBACK', 'false') === 'true';
      if (!useLocalFallback) throw err;
      return this.db.query<any[]>(
        `SELECT id, companyId, custSup, cscode, name, add1, city, country, region, tel, mobile, email, creditlimit, paydays, repid
         FROM hexsys.custsup
         WHERE companyId = ? AND custSup IN ('C', 'Z') AND name IS NOT NULL AND TRIM(name) <> ''
         ORDER BY id ASC`,
        [erpCompanyId],
      );
    }
  }

  async promoteCompany(payload: {
    companyId: number;
    targetType: 'SAMPLE' | 'CURRENT';
    erpCustomerId?: number | null;
    name: string;
    address?: string;
    city?: string;
    country?: string;
    region?: string;
    email?: string;
    phone?: string;
    createdBy?: string;
  }): Promise<{ erpCustomerId: number; erpCustomerCode: string; custSup: string; upgraded: boolean }> {
    try {
      return await this.callErp('POST', '/crm-bridge/promote', payload);
    } catch (err: any) {
      const msg = String(err?.message || '').toLowerCase();
      const isTimeoutOrGateway =
        err?.name === 'AbortError' ||
        msg.includes('timeout') ||
        msg.includes('aborted') ||
        msg.includes('504') ||
        msg.includes('econnaborted');
      const useLocalFallback = this.config.get<string>('ERP_LOCAL_DB_FALLBACK', 'false') === 'true';
      if (!useLocalFallback || isTimeoutOrGateway) {
        if (isTimeoutOrGateway) {
          throw new BadRequestException(
            'ERP promotion timed out — please refresh and check if the ERP customer was already created before retrying.',
          );
        }
        throw err;
      }

      const targetCustSup = payload.targetType === 'SAMPLE' ? 'Z' : 'C';
      if (payload.erpCustomerId) {
        const existing = await this.db.query<any[]>(
          `SELECT id, cscode FROM hexsys.custsup WHERE companyId = ? AND id = ? LIMIT 1`,
          [payload.companyId, payload.erpCustomerId],
        );
        if (existing?.[0]) {
          await this.db.execute(
            `UPDATE hexsys.custsup SET custSup = ?, modiby = ?, updatedat = NOW() WHERE id = ?`,
            [targetCustSup, String(payload.createdBy || 'CRM').slice(0, 30), existing[0].id],
          );
          return {
            erpCustomerId: Number(existing[0].id),
            erpCustomerCode: String(existing[0].cscode || ''),
            custSup: targetCustSup,
            upgraded: true,
          };
        }
      }

      const [maxRow] = await this.db.query<any[]>(
        `SELECT COALESCE(MAX(CAST(cscode AS UNSIGNED)), 1000) + 1 AS nextCode
         FROM hexsys.custsup
         WHERE companyId = ? AND cscode REGEXP '^[0-9]+$'`,
        [payload.companyId],
      );
      const nextCode = String(maxRow?.nextCode || 1001).slice(0, 10);
      const res = await this.db.execute(
        `INSERT INTO hexsys.custsup
          (companyId, custSup, cscode, name, add1, city, country, region, tel, email, paydays, farmergroupId, inscover, creaby, onetime)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0.00, ?, 'N')`,
        [
          payload.companyId,
          targetCustSup,
          nextCode,
          String(payload.name || '').trim().slice(0, 100),
          payload.address ? String(payload.address).slice(0, 255) : null,
          payload.city ? String(payload.city).slice(0, 30) : null,
          payload.country ? String(payload.country).slice(0, 55) : null,
          payload.region ? String(payload.region).slice(0, 55) : null,
          payload.phone ? String(payload.phone).slice(0, 35) : null,
          payload.email ? String(payload.email).slice(0, 250) : null,
          String(payload.createdBy || 'CRM').slice(0, 30),
        ],
      );
      return {
        erpCustomerId: Number(res.insertId),
        erpCustomerCode: nextCode,
        custSup: targetCustSup,
        upgraded: false,
      };
    }
  }
}
