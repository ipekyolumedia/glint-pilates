/**
 * Glint Pilates Studio — e-posta bildirimleri
 * Firestore'daki "notifs" koleksiyonunda gönderilmemiş (sent=false) bildirimleri bulur,
 * alıcının e-postasına hello@glintpilates.com (Google Workspace) hesabından gönderir ve "sent=true" olarak işaretler.
 * Zamanlayıcı: kur() bir kez çalıştırılır; sonra her 5 dakikada bir sendPending() çalışır.
 */
const PROJECT = 'glint-pilates-studio';
const ADMIN = 'hello@glintpilates.com';
const SITE = 'https://glintpilates.com/#panel';
const BASE = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents';

function api_(method, path, body) {
  const r = UrlFetchApp.fetch(BASE + path, {
    method: method,
    contentType: 'application/json',
    payload: body ? JSON.stringify(body) : null,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': PROJECT },
    muteHttpExceptions: true
  });
  const code = r.getResponseCode(), txt = r.getContentText();
  if (code >= 300) throw new Error(code + ' ' + txt.slice(0, 300));
  return txt ? JSON.parse(txt) : {};
}

function val_(v) {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('mapValue' in v) { const o = {}, f = v.mapValue.fields || {}; for (const k in f) o[k] = val_(f[k]); return o; }
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(val_);
  return null;
}
const obj_ = fields => val_({ mapValue: { fields: fields || {} } });
const esc_ = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function sendPending() {
  const q = { structuredQuery: {
    from: [{ collectionId: 'notifs' }],
    where: { compositeFilter: { op: 'AND', filters: [
      { fieldFilter: { field: { fieldPath: 'mail' }, op: 'EQUAL', value: { booleanValue: true } } },
      { fieldFilter: { field: { fieldPath: 'sent' }, op: 'EQUAL', value: { booleanValue: false } } }
    ] } },
    limit: 40 } };
  const rows = api_('post', ':runQuery', q).filter(r => r.document);
  if (!rows.length) return;
  let ins = {};
  try { (obj_(api_('get', '/pub/main').fields).instructors || []).forEach(i => ins[i.id] = i); } catch (e) {}
  rows.forEach(r => {
    const d = r.document, n = obj_(d.fields), path = d.name.split('/documents')[1];
    let to = null;
    if (n.to === 'admin') to = ADMIN;
    else if (String(n.to).indexOf('i:') === 0) to = (ins[n.to.slice(2)] || {}).email || null;
    else if (String(n.to).indexOf('m:') === 0) { try { to = obj_(api_('get', '/members/' + n.to.slice(2)).fields).email; } catch (e) {} }
    if (to) {
      if (MailApp.getRemainingDailyQuota() < 1) return; // kota bitti: yarın tekrar denenir
      MailApp.sendEmail({
        to: to, name: 'Glint Pilates Studio', replyTo: ADMIN,
        subject: 'Glint Pilates · ' + n.title,
        body: n.title + '\n\n' + n.body + '\n\n' + SITE,
        htmlBody: '<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px;border:1px solid #eee;border-radius:14px">' +
          '<p style="margin:0 0 4px;color:#8b7353;font-size:12px;letter-spacing:.08em;text-transform:uppercase">Glint Pilates Studio</p>' +
          '<h2 style="margin:0 0 12px;font-size:20px;color:#1a1020">' + esc_(n.title) + '</h2>' +
          '<p style="margin:0 0 20px;font-size:15px;line-height:1.5;color:#333">' + esc_(n.body) + '</p>' +
          '<a href="' + SITE + '" style="display:inline-block;background:#1a1020;color:#fff;text-decoration:none;padding:10px 18px;border-radius:999px;font-size:14px">Paneli aç</a>' +
          '<p style="margin:20px 0 0;font-size:12px;color:#999">Bu e-posta glintpilates.com online randevu sisteminden otomatik gönderildi.</p></div>'
      });
    }
    api_('patch', path + '?updateMask.fieldPaths=sent', { fields: { sent: { booleanValue: true } } });
  });
}

/** Bir kez çalıştırın: 5 dakikalık zamanlayıcıyı kurar. */
function kur() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'sendPending') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('sendPending').timeBased().everyMinutes(5).create();
  sendPending();
}
