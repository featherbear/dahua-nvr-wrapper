// Usage: pnpm hash-password <username>
// Prompts for a password and prints an APP_USERS entry (scrypt, same parameters as the app).
import { randomBytes, scryptSync } from 'node:crypto';
import { createInterface } from 'node:readline';

const name = process.argv[2];
if (!name || name.includes(':') || name.includes(',')) {
	console.error('Usage: pnpm hash-password <username>   (no ":" or "," in the name)');
	process.exit(1);
}
const rl = createInterface({ input: process.stdin, output: process.stderr });
rl.question('Password: ', (password) => {
	rl.close();
	if (password.length < 10) {
		console.error('Use at least 10 characters.');
		process.exit(1);
	}
	const salt = randomBytes(16).toString('hex');
	const hash = scryptSync(password, salt, 32).toString('hex');
	console.log(`${name}:${salt}:${hash}`);
});
