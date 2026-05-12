# MVIT Student Portal API

A complete REST API backend built with Cloudflare Workers, Hono.js, D1, and R2 for MVIT college students.

## Features
- JWT Authentication (HS256) with role-based access control (Student/Admin).
- D1 SQLite Database for high-performance edge data storage.
- R2 Object Storage for Academic Resources (PDF, DOCX, PPTX).
- Full social-media style threading/replying system with upvotes.
- Content Moderation/Reporting system for Admins.

## Prerequisites
- [Node.js](https://nodejs.org/)
- [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/install-and-update/) (`npm i -g wrangler`)
- Cloudflare Account

## Local Development Setup

1. **Install Dependencies**
   ```bash
   npm install
   ```

2. **Initialize Local Resources**
   Although you can run `wrangler dev`, it's best to setup local instances of D1 and R2 for testing:
   *(Wrangler will automatically create a `.wrangler` state folder locally for these when you run `dev`)*

3. **Database Migrations**
   Execute the schema against your local D1:
   ```bash
   npx wrangler d1 execute mvit-db --local --file=src/db/schema.sql
   ```

4. **Environment Variables**
   Create a `.dev.vars` file in the root for local secrets:
   ```env
   JWT_SECRET="super-secret-jwt-key"
   ADMIN_SECRET_KEY="mvit-admin-123"
   ```

5. **Start Development Server**
   ```bash
   npm run dev
   ```

## Deployment

1. **Create Cloudflare Resources**
   ```bash
   npx wrangler d1 create mvit-db
   # Note the returned database_id and update your wrangler.toml
   
   npx wrangler r2 bucket create mvit-resources
   ```

2. **Execute Migrations on Production**
   ```bash
   npx wrangler d1 execute mvit-db --remote --file=src/db/schema.sql
   ```

3. **Set Secrets**
   ```bash
   npx wrangler secret put JWT_SECRET
   npx wrangler secret put ADMIN_SECRET_KEY
   ```

4. **Deploy**
   ```bash
   npm run deploy
   ```

## Example API Usage (cURL)

**1. Register a Student**
```bash
curl -X POST http://localhost:8787/api/auth/register/student \
  -H "Content-Type: application/json" \
  -d '{"usn": "1MV24CS001", "email": "student@mvit.edu", "password": "password123", "name": "John Doe"}'
```

**2. Login**
```bash
curl -X POST http://localhost:8787/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email": "student@mvit.edu", "password": "password123"}'
```

*(Assuming token is stored in `$TOKEN` variable)*

**3. Get My Profile**
```bash
curl -X GET http://localhost:8787/api/auth/me \
  -H "Authorization: Bearer $TOKEN"
```

**4. Create a Thread**
```bash
curl -X POST http://localhost:8787/api/threads \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title": "Need help with Data Structures", "body": "Can someone explain BST?", "tags": ["CS", "Help"]}'
```

**5. Upload a Resource (multipart/form-data)**
```bash
curl -X POST http://localhost:8787/api/resources \
  -H "Authorization: Bearer $TOKEN" \
  -F "title=OS Notes Unit 1" \
  -F "type=notes" \
  -F "subject=Operating Systems" \
  -F "year=2" \
  -F "file=@/path/to/local/notes.pdf"
```

**6. Register as Admin**
```bash
curl -X POST http://localhost:8787/api/auth/register/admin \
  -H "Content-Type: application/json" \
  -d '{"email": "admin@mvit.edu", "password": "securepassword", "name": "Admin User", "admin_secret_key": "mvit-admin-123"}'
```
