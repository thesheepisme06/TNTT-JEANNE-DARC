import { createHash, randomBytes } from 'node:crypto';
import { academicDemo, classPreview, demo, demoUsers, get, parishReview, run } from './database.mjs';

export const port = classPreview ? 3001 : Number(process.env.PORT || 3000);
export const origin = new URL((!classPreview && process.env.APP_ORIGIN) || `http://localhost:${port}`).origin;
const callback = `${origin}/auth/google/callback`;
const clientId = process.env.GOOGLE_CLIENT_ID;
const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
export const googleEnabled = !classPreview && !demo && Boolean(clientId && clientSecret);
if (googleEnabled && !demo && !origin.startsWith('https:') && !['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname)) {
  throw new Error('Dùng APP_ORIGIN HTTPS khi bật Google cho địa chỉ ngoài máy tính này.');
}
const secure = origin.startsWith('https:') && !demo ? '; Secure' : '';
const random = () => randomBytes(32).toString('base64url');
const digest = (value) => createHash('sha256').update(value).digest('base64url');
const cookies = (request) => Object.fromEntries((request.headers.cookie || '').split(/;\s*/).map((pair) => pair.split('=')));
const cookie = (key, value, age) => `${key}=${value}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Lax${secure}`;
const sessionCookie = classPreview ? 'class_preview_session' : parishReview ? 'parish_review_session' : academicDemo ? 'academic_demo_session' : 'session';

function redirect(response, destination, headers = {}) {
  response.writeHead(303, { Location: destination, ...headers });
  response.end();
}

export function currentUser(request) {
  const values = cookies(request);
  if (demo && !academicDemo) {
    const role = Object.hasOwn(demoUsers, values.demo_role) ? values.demo_role : 'admin';
    return get('SELECT email,name,role,admin_access FROM users WHERE email=? AND enabled=1', demoUsers[role]);
  }
  if (!values[sessionCookie]) return null;
  return get(`SELECT users.email,users.name,users.role,users.admin_access FROM sessions JOIN users USING(email)
    WHERE token=? AND expires>? AND users.enabled=1`, digest(values[sessionCookie]), Date.now());
}

export function setDemoRole(response, role) {
  response.setHeader('Set-Cookie', cookie('demo_role', role, 86400));
}

export function logout(request, response) {
  const token = cookies(request)[sessionCookie];
  if (token) run('DELETE FROM sessions WHERE token=?', digest(token));
  response.setHeader('Set-Cookie', cookie(sessionCookie, '', 0));
}

export function openSession(email) {
  const session = random();
  const duration = 8 * 60 * 60;
  run('DELETE FROM sessions WHERE expires<=?', Date.now());
  run('INSERT INTO sessions VALUES (?,?,?)', digest(session), email, Date.now() + duration * 1000);
  return cookie(sessionCookie, session, duration);
}

export async function google(request, response, url) {
  if (!googleEnabled || demo) return redirect(response, '/?dang-nhap=chua-cau-hinh');
  if (url.pathname === '/auth/google') {
    const token = random();
    const verifier = random();
    run('DELETE FROM pending_login WHERE expires<=?', Date.now());
    run('INSERT INTO pending_login VALUES (?,?,?)', digest(token), verifier, Date.now() + 600000);
    const params = new URLSearchParams({ client_id: clientId, redirect_uri: callback, response_type: 'code',
      scope: 'openid email', state: token, prompt: 'select_account', code_challenge_method: 'S256', code_challenge: digest(verifier) });
    return redirect(response, `https://accounts.google.com/o/oauth2/v2/auth?${params}`, { 'Set-Cookie': cookie('oauth_state', token, 600) });
  }

  const state = url.searchParams.get('state');
  const code = url.searchParams.get('code');
  const cleared = cookie('oauth_state', '', 0);
  const finish = (result) => redirect(response, `/?dang-nhap=${result}`, { 'Set-Cookie': cleared });
  if (!state || state !== cookies(request).oauth_state || !code) return finish('thu-lai');
  const pending = get('DELETE FROM pending_login WHERE token=? AND expires>? RETURNING verifier', digest(state), Date.now());
  if (!pending) return finish('thu-lai');
  try {
    const tokens = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret,
        redirect_uri: callback, grant_type: 'authorization_code', code_verifier: pending.verifier }), signal: AbortSignal.timeout(10000),
    });
    if (!tokens.ok) return finish('thu-lai');
    const { access_token, id_token } = await tokens.json();
    if (!access_token) return finish('thu-lai');
    const identity = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${access_token}` }, signal: AbortSignal.timeout(10000),
    });
    if (!identity.ok) return finish('thu-lai');
    const profile = await identity.json();
    const email = profile.email?.toLowerCase();
    const user = email && get('SELECT 1 FROM users WHERE email=? AND enabled=1', email);
    if (!user || profile.email_verified !== true || !profile.sub) return finish('chua-cap-quyen');
    if (!email.endsWith('@gmail.com')) {
      // This ID token comes directly from Google's token endpoint in our code exchange.
      if (!id_token) return finish('chua-cap-quyen');
      const claims = JSON.parse(Buffer.from(id_token.split('.')[1], 'base64url'));
      if (claims.sub !== profile.sub || claims.aud !== clientId || claims.email?.toLowerCase() !== email ||
        claims.email_verified !== true || typeof claims.hd !== 'string' || !claims.hd ||
        !['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss) ||
        !Number.isFinite(claims.exp) || claims.exp <= Date.now() / 1000) return finish('chua-cap-quyen');
    }
    if (!run('UPDATE users SET google_id=? WHERE email=? AND enabled=1 AND (google_id IS NULL OR google_id=?)', profile.sub, email, profile.sub).changes) {
      return finish('chua-cap-quyen');
    }
    return redirect(response, '/', { 'Set-Cookie': [cleared, openSession(email)] });
  } catch {
    return finish('thu-lai');
  }
}
