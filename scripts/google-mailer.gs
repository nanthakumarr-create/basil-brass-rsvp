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
 *   poll returns new replies (last 3 days) in threads this account started with an [EV-xx] subject, then remembers
 *   their ids so each reply is handed over once. A reply to an email that was redirected from a test
 *   address counts as that test guest's reply.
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
    var props = PropertiesService.getScriptProperties();
    var seen = JSON.parse(props.getProperty("seen") || "[]"); // message ids already handed over
    var seenSet = {};
    for (var k = 0; k < seen.length; k++) seenSet[seen[k]] = true;
    var me = Session.getEffectiveUser().getEmail().toLowerCase();
    var threads = GmailApp.search("in:inbox newer_than:3d", 0, 100);
    var messages = [];
    for (var i = 0; i < threads.length; i++) {
      var all = threads[i].getMessages();
      if (all.length < 2) continue; // no reply yet
      var first = all[0];
      if (first.getFrom().toLowerCase().indexOf(me) === -1) continue; // only threads the app started
      var tag = (first.getSubject().match(/\[[A-Za-z0-9_-]+\]/) || [""])[0];
      if (!tag) continue; // only RSVP threads
      // Emails redirected from a test address carry "addressed to X, a test address": a reply counts as X's.
      var redirectedFor = (first.getPlainBody().match(/addressed to (\S+?), a test address/) || [])[1] || null;
      for (var j = 1; j < all.length; j++) {
        var m = all[j];
        var id = m.getId();
        if (seenSet[id]) continue;
        var subject = m.getSubject();
        var fromMe = m.getFrom().toLowerCase().indexOf(me) !== -1;
        // The app's own follow-ups (reminders etc.) are from me with no "Re:"; skip them.
        if (fromMe && !/^\s*re\s*:/i.test(subject)) {
          seenSet[id] = true;
          seen.push(id);
          continue;
        }
        var from = fromMe && redirectedFor ? redirectedFor : m.getFrom();
        if (!/\[[A-Za-z0-9_-]+\]/.test(subject)) subject = subject + " " + tag;
        messages.push({ id: id, from: from, subject: subject, text: m.getPlainBody(), date: m.getDate().toISOString() });
        seenSet[id] = true;
        seen.push(id);
        m.markRead();
      }
    }
    props.setProperty("seen", JSON.stringify(seen.slice(-400)));
    return { ok: true, messages: messages };
  } finally {
    lock.releaseLock();
  }
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
