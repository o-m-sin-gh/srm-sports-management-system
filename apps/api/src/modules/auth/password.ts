import { z } from 'zod';
import { badRequest } from '../../lib/errors';

export const newPassword = z.string().min(12).max(128);

export function checkPassword(value: string) {
  const text = value.trim();
  if (text.length < 12 || /^(.)\1+$/u.test(text) ||
      ['changeme@123', 'password1234', '123456789012', 'qwertyuiopas'].includes(text.toLowerCase())) {
    throw badRequest('Choose a less predictable password with at least 12 characters.');
  }
}
