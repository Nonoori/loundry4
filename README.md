# edobi SaaS V4 (Cloudflare Pages + D1 + iPaymu)

Paket lengkap V4 dengan skema database 13 tabel (termasuk `login_id` pegawai, `base_salary`, `duration_hours` order, `app_settings` WA bantuan, `subscription_plans`, `payments`, `notifications`, dan `audit_logs`).

## Cara Deploy
1. Buat database D1: `npx wrangler d1 create edobi-db`
2. Masukkan `database_id` ke `wrangler.toml`.
3. Isi Environment Variables di Dashboard Cloudflare Pages:
   - `AUTH_SECRET`
   - `IPAYMU_VA`
   - `IPAYMU_API_KEY`
   - `IPAYMU_BASE_URL`
4. Jalankan skema dan data dummy:
   ```bash
   npx wrangler d1 execute edobi-db --remote --file=./db/schema.sql
   npx wrangler d1 execute edobi-db --remote --file=./db/seed_dummy.sql
   ```
5. Push folder ke GitHub lalu deploy via Cloudflare Pages (Build output directory: `public`).
