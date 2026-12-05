/**
 * Moderación básica de nombres de jugador en cliente.
 * Alineada con backend/src/shared/usernameModeration.js.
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

export function normalizeUsername(name) {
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

export function isOffensiveUsername(name) {
  const normalized = normalizeUsername(name);
  if (!normalized) return false;
  return BLOCKED.some((term) => normalized.includes(term));
}

export function getUsernameValidationError(name) {
  if (!name?.trim()) {
    return 'Debes ingresar un nombre de usuario.';
  }
  if (name.trim().length > 20) {
    return 'El nombre no puede exceder 20 caracteres.';
  }
  if (isOffensiveUsername(name)) {
    return 'Ese nombre no está permitido.';
  }
  return null;
}
