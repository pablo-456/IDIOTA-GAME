/**
 * usernameModeration.js — Validación y moderación básica de nombres de jugador.
 * Espejo de frontend/src/shared/utils/usernameModeration.js.
 */

const LEET_MAP = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '@': 'a',
  '$': 's',
};

const BLOCKED_RAW = [
  'puta',
  'puto',
  'putas',
  'putos',
  'mierda',
  'pendejo',
  'pendeja',
  'cabron',
  'cabrona',
  'gilipollas',
  'maricon',
  'hijodeputa',
  'hijaputa',
  'coño',
  'joder',
  'jodete',
  'chinga',
  'chingar',
  'chingada',
  'verga',
  'pinche',
  'culero',
  'culera',
  'imbecil',
  'estupido',
  'estupida',
  'malparido',
  'malparida',
  'gonorrea',
  'fuck',
  'fucking',
  'shit',
  'bitch',
  'asshole',
  'bastard',
  'nigger',
  'nigga',
  'faggot',
  'cunt',
  'whore',
  'slut',
];

function normalizeUsername(name) {
  if (!name || typeof name !== 'string') return '';
  let s = name.trim().toLowerCase();
  s = s.normalize('NFD').replace(/\p{M}/gu, '');
  s = s.replace(/[0134@$]/g, (ch) => LEET_MAP[ch] ?? ch);
  s = s.replace(/[^a-z0-9]/g, '');
  return s;
}

const BLOCKED = [
  ...new Set(
    BLOCKED_RAW.map((t) => normalizeUsername(t)).filter((t) => t.length >= 4)
  ),
];

function isOffensiveUsername(name) {
  const normalized = normalizeUsername(name);
  if (!normalized) return false;
  return BLOCKED.some((term) => normalized.includes(term));
}

/**
 * Valida formato, longitud y moderación de un nombre de usuario.
 * @param {string} name
 * @returns {{ valid: boolean, username?: string, error?: string }}
 */
function validateUsername(name) {
  if (typeof name !== 'string' || !name.trim()) {
    return { valid: false, error: 'Se requiere un nombre de usuario.' };
  }
  const trimmed = name.trim();
  if (trimmed.length > 20) {
    return { valid: false, error: 'El nombre de usuario no puede exceder 20 caracteres.' };
  }
  if (isOffensiveUsername(trimmed)) {
    return { valid: false, error: 'Ese nombre no está permitido.' };
  }
  return { valid: true, username: trimmed };
}

module.exports = {
  normalizeUsername,
  isOffensiveUsername,
  validateUsername,
};
