// Usage: node scripts/lock.mjs you@gmail.com  -> prints the env line that restricts the app to that Google account.
import { createHash } from 'node:crypto';
const email = process.argv[2]?.trim().toLowerCase();
if (!email?.includes('@')) { console.error('Usage: node scripts/lock.mjs you@gmail.com'); process.exit(1); }
console.log(`VITE_ALLOWED_EMAIL_SHA256=${createHash('sha256').update(email).digest('hex')}`);
