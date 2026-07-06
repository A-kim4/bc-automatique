# Project Configuration

## Available Scripts

- `npm run dev` - Start Vite dev server (frontend only, port 3000)
- `npm run dev:full` - Start full app with Express server (tsx server.ts)
- `npm run build` - Build production bundle
- `npm run lint` - TypeScript type check (`tsc --noEmit`)

## Environment Variables

Create `.env` file with:
- `GEMINI_API_KEY` - API key for Gemini AI
- `APP_URL` - Application URL for self-referential links
- `PUPPETEER_EXECUTABLE_PATH` - Chrome executable path for PDF generation
- `DB` or `DATABASE_URL` - Turso/libsql database connection string