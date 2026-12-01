/**
 * Basil & Brass RSVP — Google mail bridge (Google Apps Script web app).
 *
 * Sends the app's emails from your Google account to any address, and hands guest
 * email replies back to the app. Deploy: Deploy > New deployment > Web app,
 * Execute as: Me, Who has access: Anyone. Put the /exec URL in GOOGLE_MAILER_URL
 * and the SECRET below in GOOGLE_MAILER_SECRET (Vercel env).
 *
 * POST {secret, action:"send", to, subject, body}  -> {ok:true}
 * POST {secret, action:"poll"}                     -> {ok:true, messages:[{id, from, subject, text, date}]}
 *   poll returns unread inbox replies in threads this account started with an [EV-xx] subject,
 *   then marks them read so each reply is handed over once.
 * POST {secret, action:"ping"}                     -> {ok:true, account, quota}
 */
var SECRET = "__SECRET__";
var SENDER_NAME = "Basil & Brass RSVP";

function doPost(e) {
  var req = {};
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || "{}");
  } catch (err) {
    return out({ ok: false, error: "bad_json" });
  }
  if (req.secret !== SECRET) return out({ ok: false, error: "unauthorized" });
  try {
    if (req.action === "send") return out(send(req));
    if (req.action === "poll") return out(poll());
    if (req.action === "ping") return out({ ok: true, account: Session.getEffectiveUser().getEmail(), quota: MailApp.getRemainingDailyQuota() });
    return out({ ok: false, error: "unknown_action" });
  } catch (err) {
    return out({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function doGet() {
  return out({ ok: true, service: "basil-brass-mailer" });
}

function send(req) {
  if (!req.to || !req.subject) return { ok: false, error: "missing_to_or_subject" };
  GmailApp.sendEmail(String(req.to), String(req.subject), String(req.body || ""), { name: SENDER_NAME });
  return { ok: true };
}

function poll() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: true, messages: [], note: "busy" };
  try {
    var me = Session.getEffectiveUser().getEmail().toLowerCase();
    var threads = GmailApp.search("in:inbox is:unread -from:me newer_than:30d", 0, 50);
    var messages = [];
    for (var i = 0; i < threads.length; i++) {
      var all = threads[i].getMessages();
      var first = all[0];
      if (first.getFrom().toLowerCase().indexOf(me) === -1) continue; // only threads the app started
      if (!/\[[A-Za-z0-9_-]+\]/.test(first.getSubject())) continue; // only RSVP threads
      for (var j = 0; j < all.length; j++) {
        var m = all[j];
        if (!m.isUnread()) continue;
        if (m.getFrom().toLowerCase().indexOf(me) !== -1) continue;
        var subject = m.getSubject();
        if (!/\[[A-Za-z0-9_-]+\]/.test(subject)) subject = subject + " " + (first.getSubject().match(/\[[A-Za-z0-9_-]+\]/) || [""])[0];
        messages.push({ id: m.getId(), from: m.getFrom(), subject: subject, text: m.getPlainBody(), date: m.getDate().toISOString() });
        m.markRead();
      }
    }
    return { ok: true, messages: messages };
  } finally {
    lock.releaseLock();
  }
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
