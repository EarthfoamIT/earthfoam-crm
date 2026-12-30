import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import mysql, { Pool, PoolConnection, RowDataPacket, ResultSetHeader } from 'mysql2/promise';

@Injectable()
export class DbService implements OnModuleDestroy {
  private readonly pool: Pool;

  constructor(private readonly config: ConfigService) {
    this.pool = mysql.createPool({
      host: this.config.get<string>('DB_HOST', '127.0.0.1'),
      port: Number(this.config.get<string>('DB_PORT', '3306')),
      user: this.config.get<string>('DB_USERNAME', 'root'),
      password: this.config.get<string>('DB_PASSWORD', ''),
      database: this.config.get<string>('DB_DATABASE', 'earthfoam_crm'),
      waitForConnections: true,
      connectionLimit: 10,
      timezone: 'Z',
      dateStrings: true,
      allowPublicKeyRetrieval: true,
    } as any);
  }

  async query<T = RowDataPacket[]>(sql: string, params: any[] = []): Promise<T> {
    const [rows] = await this.pool.query(sql, params);
    return rows as T;
  }

  async execute(sql: string, params: any[] = []): Promise<ResultSetHeader> {
    const [res] = await this.pool.execute<ResultSetHeader>(sql, params);
    return res;
  }

  async transaction<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
    const conn = await this.pool.getConnection();
    await conn.beginTransaction();
    try {
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async onModuleDestroy() {
    await this.pool.end();
  }
}
