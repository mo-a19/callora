/* Callora standalone app — static HTML/CSS/JS + localStorage.
   Demo build: browser-simulated call, fictional data, simulated
   payments/SMS/number provisioning, all labelled in the UI.
   Production: Twilio + Vapi/Retell/OpenAI Realtime + Supabase. */
(function () {
  "use strict";
  var D = window.CalloraData;
  var KEY = "callora_v1";
  var state;
  try { state = JSON.parse(localStorage.getItem(KEY)) || null; } catch (e) { state = null; }
  if (!state || !state.settings) state = D.seed();
  var view = "landing";           // landing | auth | app
  var authMode = "login";
  var section = "dashboard";
  var callFilter = "all", callSearch = "", selectedCall = null;
  var calMode = "week";
  var toastTimer = null;

  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function uid(p) { return p + Math.random().toString(36).slice(2, 9); }
  function toast(msg) {
    var t = document.getElementById("toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove("show"); }, 3200);
  }
  function me() { return state.users.find(function (u) { return u.id === state.sessionUserId; }) || null; }
  function isStaff() { var u = me(); return u && u.role === "staff"; }

  /* ---------- auth (browser demo: SHA-256 hashed, labelled) ---------- */
  function hashPw(pw) {
    if (window.crypto && crypto.subtle) {
      return crypto.subtle.digest("SHA-256", new TextEncoder().encode("callora:" + pw))
        .then(function (buf) { return Array.from(new Uint8Array(buf)).map(function (b) {
          return b.toString(16).padStart(2, "0"); }).join(""); });
    }
    var h = 0; for (var i = 0; i < pw.length; i++) h = (h * 31 + pw.charCodeAt(i)) >>> 0;
    return Promise.resolve("fallback-" + h);
  }
  function ensureDemoUsers() {
    if (!state.users.find(function (u) { return u.email === "owner@demo.callora"; })) {
      state.users.push({ id: "demo-owner", name: "Demo Owner", email: "owner@demo.callora", role: "owner", business: state.business, pw: "demo" });
      state.users.push({ id: "demo-staff", name: "Demo Staff", email: "staff@demo.callora", role: "staff", business: state.business, pw: "demo" });
    }
  }
  ensureDemoUsers();

  /* ---------- speech: listening + speaking ---------- */
  var recog = null, listening = false, handsFree = true, micArmed = false, speaking = false;
  function recognitionCtor() { return window.SpeechRecognition || window.webkitSpeechRecognition || null; }
  function speak(text, done) {
    if (!window.speechSynthesis || call.muted) { if (done) done(); return; }
    try {
      speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text.replace(/Source:.*$/, ""));
      u.lang = state.settings.language; u.rate = 1.02; speaking = true;
      u.onend = u.onerror = function () { speaking = false; if (done) done(); maybeRelisten(); };
      speechSynthesis.speak(u);
    } catch (e) { speaking = false; if (done) done(); }
  }
  function maybeRelisten() {
    if (handsFree && micArmed && call.active && !listening && !speaking) startListening();
  }
  function startListening() {
    var Ctor = recognitionCtor();
    var note = document.getElementById("mic-note");
    if (!Ctor) {
      if (note) note.textContent = "Microphone listening is not supported in this browser. Type instead — typing and the suggestion chips still work.";
      toast("Listening not supported in this browser — type instead.");
      return;
    }
    try {
      recog = new Ctor();
      recog.lang = state.settings.language;
      recog.interimResults = true; recog.continuous = false;
      recog.onresult = function (ev) {
        var interim = "", finalText = "";
        for (var i = ev.resultIndex; i < ev.results.length; i++) {
          if (ev.results[i].isFinal) finalText += ev.results[i][0].transcript;
          else interim += ev.results[i][0].transcript;
        }
        var live = document.getElementById("live-transcript");
        if (live) live.textContent = interim ? "Listening… you said: " + interim : "";
        if (finalText.trim()) { stopListening(); handleCaller(finalText.trim()); }
      };
      recog.onerror = function (ev) {
        listening = false; micArmed = false; paintMic();
        if (note) note.textContent = ev.error === "not-allowed"
          ? "Microphone permission was denied. Allow mic access in your browser, or type instead — typing and the suggestion chips still work."
          : "Listening stopped (" + ev.error + "). Tap the mic to try again, or type instead.";
      };
      recog.onend = function () { listening = false; paintMic(); };
      recog.start(); listening = true; micArmed = true; paintMic();
      if (note) note.textContent = "Listening… speak now. Tap mic again to stop.";
    } catch (e) {
      if (note) note.textContent = "Could not start the microphone. Type instead — typing and chips still work.";
    }
  }
  function stopListening() { try { if (recog) recog.stop(); } catch (e) {} listening = false; paintMic(); }
  function paintMic() {
    document.querySelectorAll(".micbtn").forEach(function (b) {
      b.classList.toggle("listening", listening);
      b.setAttribute("aria-label", listening ? "Stop listening" : "Tap to talk — Cora is listening");
    });
    var lbl = document.getElementById("mic-label");
    if (lbl) lbl.textContent = listening ? "Listening… tap to stop" : "Tap to talk — Cora is listening";
  }

  /* ---------- demo call engine ---------- */
  var call = { active: false, muted: false, started: 0, timer: null, transcript: [],
               pendingSlots: null, pendingService: "Cleaning", outcome: null, summary: "" };
  function callSay(who, text, source) {
    call.transcript.push([who, text, source || ""]);
    var box = document.getElementById("transcript");
    if (box) {
      var div = document.createElement("div");
      div.className = "msg " + (who === "ai" ? "ai" : "caller");
      div.innerHTML = esc(text) + (source ? '<span class="src">Source: ' + esc(source) + "</span>" : "");
      box.appendChild(div); box.scrollTop = box.scrollHeight;
    }
    if (who === "ai") speak(text);
  }
  function startCall() {
    call = { active: true, muted: false, started: Date.now(), timer: null, transcript: [],
             pendingSlots: null, pendingService: "Cleaning", outcome: null, summary: "" };
    var box = document.getElementById("transcript"); if (box) box.innerHTML = "";
    var sum = document.getElementById("call-summary"); if (sum) sum.innerHTML = "";
    clearInterval(call.timer);
    call.timer = setInterval(function () {
      var el = document.getElementById("call-timer");
      if (!el || !call.active) return;
      var s = Math.floor((Date.now() - call.started) / 1000);
      el.textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
    }, 500);
    animateWave();
    callSay("ai", state.settings.greeting);
    toast("Demo call connected — tap the mic and speak, or use a chip.");
  }
  function animateWave() {
    var bars = document.querySelectorAll(".wave i");
    bars.forEach(function (b) { b.style.height = (10 + Math.random() * 48) + "px"; });
    if (call.active) setTimeout(animateWave, 240);
  }
  function endCall() {
    if (!call.active) { toast("Start the demo call first."); return; }
    call.active = false; clearInterval(call.timer); stopListening(); micArmed = false;
    if (window.speechSynthesis) speechSynthesis.cancel();
    var mins = Math.max(0.4, (Date.now() - call.started) / 60000);
    var outcome = call.outcome || "answered";
    var record = { id: uid("c"), caller: "Demo Caller", number: "+1 512 555 0199",
      when: new Date().toISOString(), mins: Math.round(mins * 10) / 10, outcome: outcome,
      sentiment: outcome === "transferred" ? "urgent" : "positive",
      summary: call.summary || "Demo call completed by AI receptionist.",
      tags: [outcome], notes: "", assignee: "Jordan Lee",
      transcript: call.transcript.map(function (m) { return [m[0], m[1]]; }) };
    state.calls.unshift(record);
    state.settings.minutesUsed += Math.ceil(mins);
    state.notifications.unshift({ id: uid("n"), text: "Demo call ended: " + record.summary,
      when: new Date().toISOString(), read: false });
    save();
    var sum = document.getElementById("call-summary");
    if (sum) sum.innerHTML = "<b>Call summary</b><br>" + esc(record.summary) +
      "<br>Outcome: <b>" + esc(outcome) + "</b> · saved to Calls inbox" +
      (me() ? "" : " (log in to see it in the dashboard)") + ".";
    toast("Call ended — summary saved to Calls inbox.");
    if (view === "app") render();
  }
  function offerSlots(service) {
    call.pendingService = service;
    call.pendingSlots = D.openSlots(state, service);
    var txt = "I can book a " + service + ". Open times: " +
      call.pendingSlots.map(function (s, i) { return (i + 1) + ") " + D.fmtWhen(s.when) + " with " + s.staff; }).join(", ") +
      ". Tap a time, or say the number.";
    callSay("ai", txt);
    var box = document.getElementById("slot-row");
    if (box) box.innerHTML = call.pendingSlots.map(function (s, i) {
      return '<button class="slotbtn" data-slot="' + i + '">' + esc(D.fmtWhen(s.when)) + "</button>";
    }).join("");
    bindSlots();
  }
  function bindSlots() {
    document.querySelectorAll("[data-slot]").forEach(function (b) {
      b.onclick = function () { bookSlot(Number(b.getAttribute("data-slot"))); };
    });
  }
  function bookSlot(i) {
    var slot = call.pendingSlots && call.pendingSlots[i];
    if (!slot) return;
    state.appointments.push({ id: uid("a"), patient: "Demo Caller", service: slot.service,
      staff: slot.staff, when: slot.when, status: "booked", source: "AI call" });
    call.outcome = "booked";
    call.summary = "Booked " + slot.service + " " + D.fmtWhen(slot.when) + " with " + slot.staff + ".";
    call.pendingSlots = null; save();
    var box = document.getElementById("slot-row"); if (box) box.innerHTML = "";
    callSay("ai", "You're booked for " + slot.service + " — " + D.fmtWhen(slot.when) +
      " with " + slot.staff + ". We will send a reminder. Anything else?");
  }
  function handleCaller(text) {
    if (!call.active) startCall();
    callSay("caller", text);
    var t = text.toLowerCase();
    if (call.pendingSlots) {
      var m = t.match(/\b([1-4])\b/);
      if (m) { bookSlot(Number(m[1]) - 1); return; }
      if (/(first|earliest)/.test(t)) { bookSlot(0); return; }
    }
    var intent = D.detectIntent(text);
    var skills = state.settings.skills;
    if (intent === "emergency" || intent === "human") {
      call.outcome = "transferred";
      call.summary = intent === "emergency"
        ? "Urgent symptoms reported. Transferred to front desk as urgent."
        : "Caller asked for a human. Transferred to front desk.";
      state.messages.unshift({ id: uid("m"), from: "Demo Caller", text: call.summary,
        priority: "urgent", done: false, when: new Date().toISOString() });
      state.tasks.unshift({ id: uid("t"), text: "Follow up transferred call: " + call.summary, done: false, due: "Today" });
      save();
      callSay("ai", intent === "emergency"
        ? "I am sorry you are in pain. I am transferring you to our front desk right now as urgent, and I have flagged your call for immediate follow-up."
        : "Of course — transferring you to a member of our team now. I have passed them your details so you do not need to repeat yourself.");
      return;
    }
    if (intent === "booking" || intent === "reschedule") {
      var service = /whitening/.test(t) ? "Whitening" : /checkup|x-ray|xray/.test(t) ? "Checkup & X-ray"
        : /emergency/.test(t) ? "Emergency visit" : "Cleaning";
      if (!skills.booking) {
        call.outcome = "message";
        call.summary = "Booking skill is off, so a callback message was taken for a " + service + ".";
        state.messages.unshift({ id: uid("m"), from: "Demo Caller",
          text: "Callback to book " + service + ".", priority: "normal", done: false, when: new Date().toISOString() });
        save();
        callSay("ai", "Our online booking is paused right now, so I have taken a message and the team will call you back to arrange your " + service + ".");
        return;
      }
      offerSlots(service); return;
    }
    if (intent === "message") {
      call.outcome = "message";
      call.summary = "Message taken: " + text;
      state.messages.unshift({ id: uid("m"), from: "Demo Caller", text: text,
        priority: "normal", done: false, when: new Date().toISOString() });
      state.tasks.unshift({ id: uid("t"), text: "Callback: " + text, done: false, due: "Today" });
      save();
      callSay("ai", "Done — I have left that message and created a callback task for the team. Anything else?");
      return;
    }
    var hit = skills.answer ? D.searchKb(state.kb, text) : null;
    if (hit) { callSay("ai", hit.entry.text, hit.entry.title + " · " + hit.entry.source); return; }
    state.unanswered.unshift({ id: uid("u"), question: text, when: new Date().toISOString() });
    save();
    callSay("ai", "I do not want to guess on that. I have saved your question for the team to teach me, and they can confirm when they call back. Can I help with booking or anything else?");
  }

  /* ---------- shared UI pieces ---------- */
  function callPanelHTML() {
    var bars = ""; for (var i = 0; i < 28; i++) bars += "<i></i>";
    return '<div class="callpanel" id="callpanel">' +
      '<div class="call-head"><img src="assets/callora-logo.png" alt="Callora logo">' +
      "<div><b>" + esc(state.settings.agentName) + " · " + esc(state.business) + "</b>" +
      '<small>AI receptionist · <span id="call-timer">0:00</span></small></div>' +
      '<span class="live-dot">LIVE DEMO</span></div>' +
      '<div class="wave" aria-hidden="true">' + bars + "</div>" +
      '<div class="transcript" id="transcript"><div class="msg ai">Tap “Start demo call”, then speak with the mic, tap a suggestion, or type like a caller.</div></div>' +
      '<div id="live-transcript" style="color:#FFC9C2;font-size:13.5px;min-height:19px;margin-top:9px"></div>' +
      '<div class="chips">' +
      ["I need a cleaning appointment", "Do you take Delta Dental?", "My tooth hurts badly",
       "Please leave a message for Dr. Kim", "Talk to a human"].map(function (c) {
        return '<button class="chip" data-chip="' + esc(c) + '">' + esc(c) + "</button>"; }).join("") +
      '</div><div class="chips" id="slot-row"></div>' +
      '<div class="call-input"><button class="micbtn" id="mic-btn" aria-label="Tap to talk — Cora is listening">🎙</button>' +
      '<input id="caller-input" placeholder="Type like a caller… e.g. I need a cleaning" aria-label="Caller message">' +
      '<button class="btn" id="send-caller">Send</button></div>' +
      '<div id="mic-label" style="font-weight:750;margin-top:11px">Tap to talk — Cora is listening</div>' +
      '<div class="call-tools">' +
      '<button class="tool" id="start-call">▶ Start demo call</button>' +
      '<button class="tool" id="mute-call">Mute AI voice</button>' +
      '<button class="tool" id="keypad-call">Keypad</button>' +
      '<button class="tool ' + (handsFree ? "on" : "") + '" id="handsfree">Hands-free auto-listen</button>' +
      '<button class="tool" id="end-call" style="background:var(--coral);border-color:var(--coral);color:#fff">End call</button></div>' +
      '<div class="call-note" id="mic-note">Listening uses your browser microphone with your permission (Chrome/Edge/Safari). ' +
      "Demo call is simulated in the browser with fictional clinic data. Production uses a real Twilio number + voice AI.</div>" +
      '<div id="call-summary"></div></div>';
  }
  function bindCallPanel() {
    var start = document.getElementById("start-call");
    if (!start) return;
    start.onclick = startCall;
    document.getElementById("end-call").onclick = endCall;
    document.getElementById("mute-call").onclick = function () {
      call.muted = !call.muted; this.classList.toggle("on", call.muted);
      this.textContent = call.muted ? "Unmute AI voice" : "Mute AI voice";
      if (call.muted && window.speechSynthesis) speechSynthesis.cancel();
    };
    document.getElementById("keypad-call").onclick = function () {
      toast("Keypad: press 1 for booking, 2 for a message, 0 for a human — or just speak.");
    };
    document.getElementById("handsfree").onclick = function () {
      handsFree = !handsFree; this.classList.toggle("on", handsFree);
      toast(handsFree ? "Hands-free auto-listen on." : "Hands-free auto-listen off.");
    };
    document.getElementById("mic-btn").onclick = function () {
      if (!call.active) startCall();
      if (listening) { micArmed = false; stopListening(); }
      else startListening();
    };
    var input = document.getElementById("caller-input");
    function send() { var v = input.value.trim(); if (!v) return; input.value = ""; handleCaller(v); }
    document.getElementById("send-caller").onclick = send;
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") send(); });
    document.querySelectorAll("[data-chip]").forEach(function (b) {
      b.onclick = function () { handleCaller(b.getAttribute("data-chip")); };
    });
    paintMic();
  }

  function landingHTML() {
    return '<nav class="top"><div class="wrap"><a class="brand" href="#"><img src="assets/callora-logo.png" alt="">Callora</a>' +
      '<div class="navlinks"><a href="#how">How it works</a><a href="#features">Features</a>' +
      '<a href="#pricing">Pricing</a><a href="#faq">FAQ</a></div>' +
      '<button class="btn ghost sm" data-go="login" style="margin-left:auto">Log in</button>' +
      '<button class="btn sm" data-go="signup">Get started</button></div></nav>' +
      '<header class="hero"><div class="wrap hero-grid"><div class="hero-copy">' +
      '<span class="eyebrow">AI voice receptionist for busy businesses</span>' +
      '<h1>Never miss a call. <span class="accent">Never miss a customer.</span></h1>' +
      '<p class="lead">Callora answers your phone 24/7, answers questions from your own business information, ' +
      "books appointments into your calendar, takes messages, and transfers urgent calls to a human.</p>" +
      '<div class="cta-row"><button class="btn" id="hero-call">▶ Try the live demo call</button>' +
      '<button class="btn ghost" data-go="signup">Create free account</button></div>' +
      '<div class="trust"><span>No sign-up for the demo</span><span class="dot"></span><span>Speak with your microphone</span><span class="dot"></span><span>Fictional clinic data</span></div>' +
      '<div class="hero-points"><span><b>24/7</b> answering</span><span><b>EN + ES</b> listening</span><span><b>Real slots</b> booked live</span></div></div>' +
      '<div class="call-wrap reveal in">' +
      '<div class="float-card fc1"><span class="fc-ic">✓</span><b>Appointment booked</b><small>Cleaning · Tomorrow 8:00 AM</small></div>' +
      '<div class="float-card fc2"><span class="fc-ic">☎</span><b>Urgent call transferred</b><small>Front desk notified instantly</small></div>' +
      callPanelHTML() + "</div></div></header>" +
      '<div class="trust-strip"><div class="wrap"><p>Built for phone-first businesses</p><div class="who">' +
      "<span>Dental clinics</span><span>Salons &amp; spas</span><span>Trades</span><span>Law firms</span><span>Clinics</span><span>Agencies</span>" +
      "</div></div></div>" +
      '<div class="stats"><div class="wrap"><div class="grid">' +
      '<div class="stat reveal"><b><span data-count="24">0</span>/7</b><span>Calls answered, nights and weekends included</span></div>' +
      '<div class="stat reveal d1"><b><span data-count="100">0</span>%</b><span>Of calls transcribed, summarised and logged</span></div>' +
      '<div class="stat reveal d2"><b>&lt;<span data-count="2">0</span>s</b><span>To pick up — no hold music, no voicemail tag</span></div>' +
      '<div class="stat reveal d3"><b><span data-count="600">0</span> min</b><span>Included monthly on the Growth plan</span></div>' +
      '</div><p class="fine">Illustrative product figures. Demo clinic data is fictional; production runs on a real Twilio number with a voice AI provider.</p></div></div>' +
      '<section class="white" id="how"><div class="wrap"><div class="sec-head reveal"><span class="kicker">How it works</span><h2>Live in an afternoon</h2>' +
      '<p class="sub">Set up in an afternoon. Your existing number forwards to Callora when you are busy, closed, or always.</p></div>' +
      '<div class="grid3">' +
      [["1", "Teach Callora your business", "Paste your website link or add services, prices, hours and policies. Callora answers only from your information."],
        ["2", "Callora answers every call", "Callers speak naturally. Callora listens, answers, books into real open slots, and takes messages."],
        ["3", "You see everything", "Every call lands in your dashboard with transcript, summary, booking and follow-up tasks."]]
        .map(function (s, i) {
          var visual = i === 0
            ? '<div class="mini-visual"><div class="mv-row"><span>yourbusiness.com</span><span class="badge green">indexed</span></div><div class="mv-row"><span>Services &amp; prices</span><span>24 pages</span></div><div class="mv-row"><span>Insurance &amp; policies</span><span>ready</span></div></div>'
            : i === 1
            ? '<div class="mini-visual"><div class="mv-wave">' + "<i></i>".repeat(18) + '</div><div class="mv-row"><span>“I need a cleaning”</span><span class="badge">booking</span></div></div>'
            : '<div class="mini-visual"><div class="mv-row"><span>Cleaning booked</span><span class="badge green">Tomorrow 8:00</span></div><div class="mv-row"><span>Message for Dr. Kim</span><span class="badge">callback</span></div><div class="mv-row"><span>Urgent transfer</span><span class="badge red">flagged</span></div></div>';
          return '<div class="card reveal d' + i + '"><div class="stepnum">' + s[0] + "</div><h3>" + s[1] + "</h3><p>" + s[2] + "</p>" + visual + "</div>"; }).join("") +
      '</div></div></section>' +
      '<section id="features"><div class="wrap"><div class="sec-head reveal"><span class="kicker">Features</span>' +
      '<h2>Everything a great receptionist does</h2>' +
      '<p class="sub">Built for clinics, salons, trades, law firms and any business that lives on the phone.</p></div>' +
      '<div class="bento">' +
      '<div class="card wide reveal"><div class="b-ic">🎙</div><h3>Listens and talks naturally</h3><p>Real speech recognition with a live transcript and hands-free conversation in English and Spanish. Callers just speak — no menus, no “press 1”.</p>' +
      '<div class="mini-visual"><div class="mv-wave">' + "<i></i>".repeat(22) + '</div><div class="mv-row"><span>Listening… “Do you take Delta Dental?”</span><span class="badge green">answered</span></div></div></div>' +
      '<div class="card tall reveal d1"><div class="b-ic">📅</div><h3>Books real appointments</h3><p>Checks staff calendars and service durations, offers genuine open slots, confirms the booking and sends reminders. The appointment lands in your calendar before the caller hangs up.</p>' +
      '<div class="mini-visual" style="background:rgba(255,255,255,.07);border-color:rgba(255,255,255,.12)"><div class="mv-row" style="color:#E8EEF2"><span>Cleaning · Dr. Kim</span><span class="badge green">booked</span></div><div class="mv-row" style="color:#E8EEF2"><span>Check-up · Dr. Lee</span><span class="badge">reminder set</span></div></div></div>' +
      '<div class="card reveal d2"><div class="b-ic">🛡</div><h3>Guardrails you control</h3><p>Never invents prices, never gives medical advice, transfers emergencies and angry callers to a human.</p></div>' +
      '<div class="card reveal"><div class="b-ic">🧠</div><h3>Learns from your website</h3><p>Paste a link, Callora indexes your pages and answers with sources. Teach it anything it misses.</p></div>' +
      '<div class="card reveal d1"><div class="b-ic">📋</div><h3>Transcripts and summaries</h3><p>Every call in the inbox with outcome, sentiment, tags and action items.</p></div>' +
      '<div class="card wide reveal d2"><div class="b-ic">📈</div><h3>Analytics that matter</h3><p>Answer rate, booking conversion, peak hours, top questions and minutes saved — so you see exactly what the phone is worth.</p></div>' +
      "</div></div></section>" +
      '<section class="white"><div class="wrap"><div class="sec-head center reveal"><span class="kicker">Why Callora</span>' +
      '<h2>Missed calls are missed revenue</h2><p class="sub">Most callers never leave a voicemail. They call the next business on the list.</p></div>' +
      '<div class="compare">' +
      '<div class="card without reveal"><h3>Without Callora</h3><ul>' +
      "<li><span class=\"x\">✕</span> After-hours calls go to voicemail — and competitors</li>" +
      "<li><span class=\"x\">✕</span> Front desk interrupted all day by routine questions</li>" +
      "<li><span class=\"x\">✕</span> No record of who called, or what they wanted</li>" +
      "<li><span class=\"x\">✕</span> Bookings lost while staff are with customers</li></ul></div>" +
      '<div class="card with reveal d1"><h3>With Callora</h3><ul>' +
      "<li><span class=\"tick\">✓</span> Every call answered in seconds, 24/7</li>" +
      "<li><span class=\"tick\">✓</span> Routine questions handled, humans get the urgent ones</li>" +
      "<li><span class=\"tick\">✓</span> Transcript, summary and follow-up for every call</li>" +
      "<li><span class=\"tick\">✓</span> Appointments booked straight into the calendar</li></ul></div>" +
      "</div></div></section>" +
      '<section id="pricing"><div class="wrap"><div class="sec-head center reveal"><span class="kicker">Pricing</span><h2>Simple pricing</h2>' +
      '<p class="sub">Less than one missed appointment a month. Cancel anytime.</p></div><div class="grid3">' +
      [["Starter", 49, "200 minutes", ["1 phone number", "Booking + messages", "Call transcripts", "Email support"]],
        ["Growth", 99, "600 minutes", ["1 phone number", "Website knowledge base", "Analytics + teach-the-AI", "SMS reminders"]],
        ["Scale", 199, "1,500 minutes", ["3 phone numbers", "Multiple locations", "Custom guardrails", "Priority support"]]]
        .map(function (p, i) {
          return '<div class="card reveal d' + i + (i === 1 ? " pop" : "") + '">' + (i === 1 ? '<span class="pop-tag">MOST POPULAR</span>' : "") +
            "<h3>" + p[0] + '</h3><div class="price">$' + p[1] + "<span>/month · " + p[2] + "</span></div><ul>" +
            p[3].map(function (x) { return "<li>✓ " + x + "</li>"; }).join("") +
            '</ul><button class="btn' + (i === 1 ? "" : " ghost") + '" data-go="signup">Start with ' + p[0] + "</button></div>";
        }).join("") + '</div></div></section>' +
      '<section class="white" id="faq"><div class="wrap"><div class="sec-head reveal"><span class="kicker">FAQ</span><h2>Questions</h2></div>' +
      [["Does Callora really listen?", "Yes — in this demo your browser microphone transcribes your voice live, and Callora answers and books from what you say. In production the same flow runs on a real phone number via Twilio and a voice AI provider."],
        ["What if Callora does not know the answer?", "It says so honestly, saves the question in your teach-the-AI queue, and offers a callback or human transfer. It never invents prices or advice."],
        ["Can it use my existing number?", "Yes. Forward your existing number to Callora always, or only when busy or after hours. Setup instructions are inside the dashboard."],
        ["Is my data private?", "Call transcripts and bookings live in your workspace. API keys for Twilio and voice AI stay in server environment variables, never in the browser."]]
        .map(function (f) { return "<details><summary>" + f[0] + "</summary><p>" + f[1] + "</p></details>"; }).join("") +
      '<div class="final" style="margin-top:44px"><h2>Your next customer is calling now.</h2>' +
      "<p>Make sure someone great answers — even at 2am.</p>" +
      '<button class="btn" data-go="signup">Create your Callora account</button></div></div></section>' +
      '<footer><div class="wrap"><div class="foot-grid">' +
      '<div><span class="brand" style="font-size:20px"><img src="assets/callora-logo.png" alt="" style="width:38px;height:38px">Callora</span>' +
      '<p style="line-height:1.65;max-width:320px">The AI voice receptionist that answers every call, books the appointment, and tells you everything.</p></div>' +
      '<div><h4>Product</h4><a href="#how">How it works</a><a href="#features">Features</a><a href="#pricing">Pricing</a><a href="#faq">FAQ</a></div>' +
      '<div><h4>Get started</h4><a href="#" data-go="signup">Create account</a><a href="#" data-go="login">Log in</a><a href="#callpanel">Live demo call</a></div>' +
      '<div><h4>Good to know</h4><a href="#faq">Does it really listen?</a><a href="#faq">Your existing number</a><a href="#faq">Data &amp; privacy</a></div>' +
      '</div><div class="foot-base"><span>© 2026 Callora</span>' +
      '<span>Demo data is fictional · production via Twilio + voice AI</span>' +
      '<span style="margin-left:auto">Never miss a call.</span></div></div></footer>';
  }

  function authHTML() {
    var isSignup = authMode === "signup";
    return '<div class="auth"><div class="auth-side"><a class="brand" href="#" id="auth-home-side"><img src="assets/callora-logo.png" alt="">Callora</a>' +
      '<div><h2>Your phone, answered beautifully.</h2>' +
      '<p>Callora picks up in seconds, books into your calendar, and logs every call with a transcript and summary.</p>' +
      '<div class="auth-feats"><div><i>🎙</i> Listens and talks in English &amp; Spanish</div>' +
      '<div><i>📅</i> Books real open slots, sends reminders</div>' +
      '<div><i>🛡</i> Transfers urgent calls to your team</div></div></div>' +
      '<div class="auth-quote">“The demo call booked a cleaning while I watched. That is exactly what my front desk needs at 7pm.”<br><small>— Demo clinic owner</small></div></div>' +
      '<div class="auth-main"><div class="auth-card">' +
      '<a class="brand" href="#" id="auth-home"><img src="assets/callora-logo.png" alt="">Callora</a>' +
      "<h2 style=\"font-size:29px;margin-top:20px\">" + (isSignup ? "Create your account" : authMode === "forgot" ? "Reset password" : "Welcome back") + "</h2>" +
      '<p class="sub" style="font-size:15.5px">' + (isSignup
        ? "Your own workspace with starter clinic data. Password is hashed in this browser demo."
        : authMode === "forgot" ? "We will create a reset token (simulated email in this demo)."
        : "Log in to your Callora dashboard.") + "</p>" +
      '<div id="auth-msg"></div><form id="auth-form">' +
      (isSignup ? '<label>Business name</label><input name="business" required placeholder="BrightSmile Dental Studio">' +
                  '<label>Your name</label><input name="name" required placeholder="Jordan Blake">' : "") +
      '<label>Email</label><input name="email" type="email" required placeholder="you@business.com">' +
      (authMode !== "forgot" ? '<label>Password</label><input name="password" type="password" required minlength="6" placeholder="••••••••">' : "") +
      (isSignup ? '<label>Confirm password</label><input name="confirm" type="password" required minlength="6" placeholder="••••••••">' : "") +
      '<button class="btn" style="width:100%;justify-content:center;margin-top:22px">' +
      (isSignup ? "Create account" : authMode === "forgot" ? "Send reset token" : "Log in") + "</button></form>" +
      (authMode === "login" ?
        '<div class="demo-row"><button class="btn dark" id="demo-owner">Demo Owner</button>' +
        '<button class="btn ghost" id="demo-staff">Demo Staff</button></div>' +
        '<p style="text-align:center;color:var(--muted)">One-click demo accounts, no sign-up needed.</p>' : "") +
      '<p style="text-align:center;margin-top:18px">' +
      (isSignup ? 'Already have an account? <a href="#" data-auth="login"><b>Log in</b></a>'
        : authMode === "forgot" ? '<a href="#" data-auth="login"><b>Back to login</b></a>'
        : 'New to Callora? <a href="#" data-auth="signup"><b>Create account</b></a> · <a href="#" data-auth="forgot"><b>Forgot password?</b></a>') +
      "</p></div></div></div>";
  }
  function bindAuth() {
    ["auth-home", "auth-home-side"].forEach(function (id) {
      var home = document.getElementById(id);
      if (home) home.onclick = function (e) { e.preventDefault(); view = "landing"; render(); };
    });
    document.querySelectorAll("[data-auth]").forEach(function (a) {
      a.onclick = function (e) { e.preventDefault(); authMode = a.getAttribute("data-auth"); render(); };
    });
    function msg(text, ok) {
      document.getElementById("auth-msg").innerHTML =
        '<div class="' + (ok ? "ok" : "err") + '">' + esc(text) + "</div>";
    }
    var form = document.getElementById("auth-form");
    form.onsubmit = function (e) {
      e.preventDefault();
      var fd = new FormData(form);
      var email = String(fd.get("email") || "").trim().toLowerCase();
      if (authMode === "forgot") {
        msg("Reset token created (simulated email): " + uid("rst-") + " — in production this is emailed securely.", true);
        return;
      }
      var pw = String(fd.get("password") || "");
      hashPw(pw).then(function (hash) {
        if (authMode === "signup") {
          if (pw !== String(fd.get("confirm") || "")) { msg("Passwords do not match."); return; }
          if (state.users.find(function (u) { return u.email === email; })) {
            msg("An account with this email already exists. Log in instead."); return;
          }
          var user = { id: uid("u"), name: String(fd.get("name")), email: email, role: "owner",
                       business: String(fd.get("business")), pw: hash };
          state.users.push(user); state.business = user.business;
          state.sessionUserId = user.id; save();
          view = "app"; section = "dashboard"; render();
          toast("Welcome to Callora, " + user.name + " — your workspace is ready.");
        } else {
          var found = state.users.find(function (u) { return u.email === email; });
          if (!found || (found.pw !== hash && found.pw !== "demo")) {
            msg("Wrong email or password. Try again, or use a demo account below."); return;
          }
          state.sessionUserId = found.id; save();
          view = "app"; section = "dashboard"; render();
          toast("Welcome back, " + found.name + ".");
        }
      });
    };
    var owner = document.getElementById("demo-owner"), staff = document.getElementById("demo-staff");
    if (owner) owner.onclick = function () { state.sessionUserId = "demo-owner"; save(); view = "app"; section = "dashboard"; render(); };
    if (staff) staff.onclick = function () { state.sessionUserId = "demo-staff"; save(); view = "app"; section = "dashboard"; render(); };
  }

  /* ---------- app sections ---------- */
  function kpis() {
    var booked = state.calls.filter(function (c) { return c.outcome === "booked"; }).length;
    var transferred = state.calls.filter(function (c) { return c.outcome === "transferred"; }).length;
    var msgs = state.messages.filter(function (m) { return !m.done; }).length;
    return [["Calls handled", state.calls.length, "by AI receptionist"],
            ["Appointments booked", state.appointments.filter(function (a) { return a.status === "booked"; }).length, booked + " from AI calls"],
            ["Messages waiting", msgs, "callback tasks open"],
            ["Transferred to human", transferred, "urgent or requested"]];
  }
  function dashboardHTML() {
    var days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    var vals = days.map(function (_, i) { return 4 + ((state.calls.length * (i + 3)) % 11); });
    var max = Math.max.apply(null, vals);
    var heat = ""; for (var i = 0; i < 36; i++) {
      var v = (i * 37 + state.calls.length * 13) % 100;
      heat += '<i style="background:rgba(232,74,60,' + (0.12 + v / 130) + ')" title="Calls heat"></i>';
    }
    return head("Dashboard", "Good day — here is what " + state.settings.agentName + " handled for " + state.business + ".") +
      '<div class="kpis">' + kpis().map(function (k) {
        return '<div class="kpi"><small>' + k[0] + "</small><b>" + k[1] + "</b><span>" + k[2] + "</span></div>"; }).join("") + "</div>" +
      '<div class="panel"><h3>Try a live demo call</h3>' + callPanelHTML() + "</div>" +
      '<div class="panel"><h3>Calls this week</h3><div class="bars">' +
      vals.map(function (v, i) { return '<div class="bar" style="height:' + Math.round(v / max * 130) + 'px"><span>' + days[i] + "</span></div>"; }).join("") +
      '</div><div style="height:26px"></div><h3>Busiest hours</h3><div class="heat">' + heat + "</div>" +
      '<p style="color:var(--muted)">Money saved estimate: <b style="color:var(--green)">$' +
      (state.settings.minutesUsed * 0.55).toFixed(0) + "</b> in receptionist time this month (illustrative).</p></div>" +
      '<div class="panel"><h3>Recent activity</h3>' + state.notifications.slice(0, 6).map(function (n) {
        return "<p>• " + esc(n.text) + ' <span style="color:var(--muted)">· ' + esc(D.fmtWhen(n.when)) + "</span></p>"; }).join("") + "</div>";
  }
  function head(title, sub) {
    return '<div class="pagehead"><div><h2>' + esc(title) + '</h2><p class="sub">' + esc(sub) + "</p></div></div>";
  }
  function badge(outcome) {
    var cls = outcome === "booked" ? "green" : outcome === "transferred" ? "red" : outcome === "message" ? "" : "ink";
    return '<span class="badge ' + cls + '">' + esc(outcome) + "</span>";
  }
  function callsHTML() {
    var list = state.calls.filter(function (c) {
      return (callFilter === "all" || c.outcome === callFilter) &&
        (!callSearch || (c.caller + c.summary).toLowerCase().indexOf(callSearch.toLowerCase()) >= 0);
    });
    var sel = state.calls.find(function (c) { return c.id === selectedCall; });
    return head("Calls inbox", "Every call with transcript, summary and follow-ups.") +
      '<div class="filters"><input id="call-search" placeholder="Search caller or keyword…" value="' + esc(callSearch) + '">' +
      '<select id="call-filter">' + ["all", "booked", "answered", "message", "transferred"].map(function (f) {
        return '<option value="' + f + '"' + (callFilter === f ? " selected" : "") + ">" + f + "</option>"; }).join("") + "</select></div>" +
      '<div class="panel" style="margin-top:0"><table><tr><th>Caller</th><th>When</th><th>Outcome</th><th>Summary</th><th></th></tr>' +
      list.map(function (c) {
        return "<tr><td><b>" + esc(c.caller) + "</b><br><small>" + esc(c.number) + "</small></td><td>" + esc(D.fmtWhen(c.when)) +
          "<br><small>" + c.mins + " min</small></td><td>" + badge(c.outcome) + "</td><td>" + esc(c.summary) +
          '</td><td><button class="mini" data-open-call="' + c.id + '">Open</button></td></tr>';
      }).join("") + "</table>" + (list.length ? "" : "<p>No calls match.</p>") + "</div>" +
      (sel ? '<div class="panel"><h3>' + esc(sel.caller) + " · " + badge(sel.outcome) + "</h3>" +
        '<div class="wave" style="background:var(--ink);border-radius:14px;padding:0 14px">' +
        Array.from({ length: 32 }, function (_, i) { return '<i style="height:' + (10 + (i * 29) % 44) + 'px"></i>'; }).join("") + "</div>" +
        '<button class="btn sm" id="play-rec">▶ Play recording (simulated)</button> ' +
        '<span id="play-state" style="color:var(--muted);font-weight:650"></span>' +
        "<p><b>AI summary:</b> " + esc(sel.summary) + "</p>" +
        sel.transcript.map(function (m) {
          return "<p><b>" + (m[0] === "ai" ? state.settings.agentName : sel.caller) + ":</b> " + esc(m[1]) + "</p>"; }).join("") +
        '<div class="formgrid"><div><label>Tags (comma separated)</label><input id="call-tags" value="' + esc(sel.tags.join(", ")) + '"></div>' +
        '<div><label>Assign to</label><select id="call-assign">' + state.staff.map(function (s) {
          return "<option" + (sel.assignee === s.name ? " selected" : "") + ">" + esc(s.name) + "</option>"; }).join("") + "</select></div></div>" +
        '<label>Notes</label><textarea id="call-notes">' + esc(sel.notes) + "</textarea>" +
        '<div class="rowbtns" style="margin-top:14px"><button class="btn sm" id="save-call">Save</button>' +
        '<button class="btn ghost sm" id="callback-call">Create callback task</button></div></div>' : "");
  }
  function calendarHTML() {
    var sorted = state.appointments.slice().sort(function (a, b) { return new Date(a.when) - new Date(b.when); });
    return head("Calendar", "Appointments booked by AI and your team. " + calMode + " view.") +
      '<div class="filters"><button class="mini" data-cal="week">Week</button><button class="mini" data-cal="day">Day</button></div>' +
      '<div class="panel" style="margin-top:0"><table><tr><th>When</th><th>Patient</th><th>Service</th><th>Staff</th><th>Status</th><th>Actions</th></tr>' +
      sorted.map(function (a) {
        return "<tr><td>" + esc(D.fmtWhen(a.when)) + "</td><td><b>" + esc(a.patient) + "</b><br><small>" + esc(a.source) +
          "</small></td><td>" + esc(a.service) + "</td><td>" + esc(a.staff) + "</td><td>" + badge(a.status) + "</td>" +
          '<td><div class="rowbtns"><button class="mini" data-resched="' + a.id + '">Reschedule +1 day</button>' +
          '<button class="mini" data-cancel="' + a.id + '">Cancel</button>' +
          '<button class="mini" data-noshow="' + a.id + '">No-show</button></div></td></tr>';
      }).join("") + "</table></div>" +
      '<div class="panel"><h3>Book manually</h3><form id="manual-book"><div class="formgrid">' +
      '<div><label>Patient name</label><input name="patient" required></div>' +
      '<div><label>Service</label><select name="service">' + state.services.map(function (s) {
        return "<option>" + esc(s.name) + "</option>"; }).join("") + "</select></div>" +
      '<div><label>Staff</label><select name="staff">' + state.staff.map(function (s) {
        return "<option>" + esc(s.name) + "</option>"; }).join("") + "</select></div>" +
      '<div><label>Date & time</label><input name="when" type="datetime-local" required></div></div>' +
      '<button class="btn" style="margin-top:18px">Add appointment</button></form>' +
      "<p style='color:var(--muted)'>Services: " + state.services.map(function (s) {
        return esc(s.name) + " (" + s.mins + " min, $" + s.price + ")"; }).join(" · ") +
      ". Reminders by SMS are simulated in this demo.</p></div>";
  }
  function messagesHTML() {
    return head("Messages & follow-ups", "Messages taken by AI and the tasks they created.") +
      '<div class="panel" style="margin-top:0"><h3>Messages</h3>' +
      state.messages.map(function (m) {
        return "<p>" + (m.priority === "urgent" ? '<span class="badge red">urgent</span> ' : "") +
          "<b>" + esc(m.from) + ":</b> " + esc(m.text) + ' <span style="color:var(--muted)">· ' + esc(D.fmtWhen(m.when)) + "</span> " +
          (m.done ? '<span class="badge green">done</span>' : '<button class="mini" data-msg-done="' + m.id + '">Mark done</button>') + "</p>";
      }).join("") + "</div>" +
      '<div class="panel"><h3>Follow-up tasks</h3>' + state.tasks.map(function (t) {
        return '<label class="switch"><input type="checkbox" data-task="' + t.id + '"' + (t.done ? " checked" : "") + "> " +
          esc(t.text) + ' <span style="color:var(--muted)">(' + esc(t.due) + ")</span></label>";
      }).join("") + "</div>";
  }
  function knowledgeHTML() {
    return head("Knowledge base", "What " + state.settings.agentName + " knows. Answers cite their source.") +
      '<div class="panel" style="margin-top:0"><h3>Add your website</h3>' +
      '<p style="color:var(--muted)">Paste a public website link. On Netlify, Callora reads the homepage and linked pages and indexes them. Locally this honestly fails and you can paste text instead.</p>' +
      '<form id="site-form"><div class="filters"><input name="url" type="url" required placeholder="https://yourbusiness.com" style="flex:1">' +
      '<button class="btn">Import website</button></div></form><div id="site-msg"></div></div>' +
      '<div class="panel"><h3>Sources</h3>' + state.kb.map(function (k) {
        return "<p><b>" + esc(k.title) + "</b> " + '<span class="badge ink">' + esc(k.source) + "</span><br>" +
          '<span style="color:var(--muted)">' + esc(k.text) + '</span> <button class="mini" data-kb-del="' + k.id + '">Delete</button></p>';
      }).join("") + "</div>" +
      '<div class="grid2"><div class="panel" style="margin-top:0"><h3>Add Q&A / paste text</h3><form id="kb-form">' +
      '<label>Title</label><input name="title" required placeholder="Sedation options">' +
      '<label>Answer text</label><textarea name="text" required placeholder="We offer nitrous oxide sedation…"></textarea>' +
      '<button class="btn" style="margin-top:14px">Add to knowledge</button></form></div>' +
      '<div class="panel" style="margin-top:0"><h3>Teach the AI — unanswered</h3>' +
      (state.unanswered.length ? state.unanswered.map(function (u) {
        return '<form class="teach-form" data-id="' + u.id + '"><p><b>' + esc(u.question) + "</b></p>" +
          '<input name="answer" required placeholder="Type the correct answer…">' +
          '<button class="btn sm" style="margin-top:9px">Teach</button></form>';
      }).join("") : "<p>No unanswered questions. </p>") + "</div></div>" +
      '<div class="panel"><h3>Test playground</h3><p style="color:var(--muted)">Ask like a caller — by voice or typing.</p>' +
      '<div class="filters"><button class="micbtn" id="kb-mic" aria-label="Ask by voice">🎙</button>' +
      '<input id="kb-q" placeholder="Do you take Delta Dental?" style="flex:1">' +
      '<button class="btn" id="kb-ask">Ask</button></div><div id="kb-a"></div></div>';
  }
  function agentHTML() {
    var s = state.settings;
    return head("Agent setup", "Voice, greeting, skills and guardrails. Changes affect the demo call immediately.") +
      '<form id="agent-form"><div class="panel" style="margin-top:0"><div class="formgrid">' +
      '<div><label>Agent name</label><input name="agentName" value="' + esc(s.agentName) + '"></div>' +
      '<div><label>Voice</label><select name="voice">' + ["Warm female", "Calm male", "Bright female", "Deep male"].map(function (v) {
        return "<option" + (s.voice === v ? " selected" : "") + ">" + v + "</option>"; }).join("") + "</select></div>" +
      '<div><label>Tone</label><select name="tone">' + ["Friendly", "Professional", "Brief"].map(function (v) {
        return "<option" + (s.tone === v ? " selected" : "") + ">" + v + "</option>"; }).join("") + "</select></div>" +
      '<div><label>Language</label><select name="language"><option value="en-US"' + (s.language === "en-US" ? " selected" : "") +
      '>English (US)</option><option value="es-ES"' + (s.language === "es-ES" ? " selected" : "") + ">Spanish</option></select></div>" +
      '<div><label>Business hours</label><input name="hours" value="' + esc(s.hours) + '"></div></div>' +
      '<label>Greeting</label><textarea name="greeting">' + esc(s.greeting) + "</textarea>" +
      '<label>Guardrails</label><textarea name="guardrails">' + esc(s.guardrails) + "</textarea>" +
      ["answer", "booking", "reschedule", "messages", "transfer"].map(function (k) {
        return '<label class="switch"><input type="checkbox" name="skill-' + k + '"' + (s.skills[k] ? " checked" : "") +
          "> Skill: " + k + "</label>"; }).join("") +
      '<button class="btn" style="margin-top:14px">Save agent setup</button></div></form>';
  }
  function phoneHTML() {
    var s = state.settings;
    return head("Phone number & setup", "Your Callora number and call forwarding. Provisioning is simulated in this demo.") +
      '<div class="panel" style="margin-top:0"><h3>Your number</h3><div class="price" style="font-size:34px">' + esc(s.phoneNumber) + "</div>" +
      '<p style="color:var(--muted)">Simulated demo number. Production: buy a Twilio number with Voice, point its webhook to your Callora server.</p>' +
      '<form id="number-form"><div class="filters"><select name="area"><option>512 Austin</option><option>214 Dallas</option>' +
      '<option>713 Houston</option><option>415 San Francisco</option></select>' +
      '<button class="btn">Get new number (simulated)</button></div></form>' +
      '<label class="switch"><input type="checkbox" id="spam-block"' + (s.spamBlock ? " checked" : "") + "> Spam call blocking</label>" +
      '<label class="switch"><input type="checkbox" id="voicemail"' + (s.voicemail ? " checked" : "") + "> Voicemail fallback</label></div>" +
      '<div class="panel"><h3>Forward your existing number</h3>' +
      "<p>Dial <b>*72</b> then your Callora number to forward all calls. Dial <b>*73</b> to stop. " +
      "For busy/no-answer only, use <b>*90</b> / <b>*92</b> with your carrier. Codes vary by carrier — check with yours.</p>" +
      '<button class="btn" id="test-call">Place test call</button></div>';
  }
  function analyticsHTML() {
    var total = Math.max(1, state.calls.length);
    var booked = state.calls.filter(function (c) { return c.outcome === "booked"; }).length;
    var transferred = state.calls.filter(function (c) { return c.outcome === "transferred"; }).length;
    return head("Analytics", "How your AI receptionist is performing.") +
      '<div class="kpis">' +
      [["Answer rate", "100%", "no missed calls"], ["Booking conversion", Math.round(booked / total * 100) + "%", booked + " of " + total + " calls"],
       ["Transfer rate", Math.round(transferred / total * 100) + "%", "to human team"],
       ["Minutes used", state.settings.minutesUsed, state.settings.plan + " plan"]]
        .map(function (k) { return '<div class="kpi"><small>' + k[0] + "</small><b>" + k[1] + "</b><span>" + k[2] + "</span></div>"; }).join("") +
      '</div><div class="panel"><h3>Top questions</h3><p>• Insurance accepted (Delta Dental, Cigna, Aetna)</p>' +
      "<p>• Cleaning availability and prices</p><p>• Opening hours and parking</p>" +
      "<h3 style='margin-top:22px'>Knowledge gaps</h3>" +
      (state.unanswered.length ? state.unanswered.map(function (u) { return "<p>• " + esc(u.question) + "</p>"; }).join("")
        : "<p>None — teach the AI from the Knowledge page when questions appear.</p>") + "</div>";
  }
  function billingHTML() {
    var plans = [["Starter", 49, 200], ["Growth", 99, 600], ["Scale", 199, 1500]];
    var cur = plans.find(function (p) { return p[0] === state.settings.plan; }) || plans[1];
    var pct = Math.min(100, Math.round(state.settings.minutesUsed / cur[2] * 100));
    return head("Plans & billing", "Payments are simulated in this demo. Production uses Stripe.") +
      '<div class="panel" style="margin-top:0"><h3>Minutes usage — ' + esc(cur[0]) + "</h3>" +
      '<div class="meter"><i style="width:' + pct + '%"></i></div>' +
      "<p>" + state.settings.minutesUsed + " of " + cur[2] + " minutes used (" + pct + "%).</p></div>" +
      '<div class="grid3">' + plans.map(function (p, i) {
        var active = state.settings.plan === p[0];
        return '<div class="card' + (i === 1 ? " pop" : "") + '"><h3>' + p[0] + '</h3><div class="price">$' + p[1] +
          "<span>/month · " + p[2] + ' minutes</span></div><button class="btn' + (active ? " ghost" : "") +
          '" data-plan="' + p[0] + '" style="margin-top:16px">' + (active ? "Current plan" : "Switch to " + p[0]) + "</button></div>";
      }).join("") + "</div>";
  }
  function settingsHTML() {
    var u = me();
    return head("Settings", "Profile, password and demo data.") +
      '<div class="panel" style="margin-top:0"><h3>Profile</h3><form id="profile-form"><div class="formgrid">' +
      '<div><label>Your name</label><input name="name" value="' + esc(u.name) + '"></div>' +
      '<div><label>Business name</label><input name="business" value="' + esc(state.business) + '"></div></div>' +
      '<p style="color:var(--muted)">Email: ' + esc(u.email) + " · Role: " + esc(u.role) + "</p>" +
      '<button class="btn">Save profile</button></form></div>' +
      '<div class="panel"><h3>Change password</h3><form id="pw-form"><div class="formgrid">' +
      '<div><label>Current password</label><input name="current" type="password" required></div>' +
      '<div><label>New password</label><input name="next" type="password" required minlength="6"></div></div>' +
      '<button class="btn" style="margin-top:14px">Change password</button></form><div id="pw-msg"></div></div>' +
      '<div class="panel"><h3>Notifications</h3>' + state.notifications.slice(0, 8).map(function (n) {
        return "<p>• " + esc(n.text) + "</p>"; }).join("") + "</div>" +
      '<div class="panel"><h3>Demo data</h3><p style="color:var(--muted)">Reset restores the fictional clinic seed. Your account stays.</p>' +
      '<button class="btn ghost" id="reset-demo">Reset demo data</button></div>';
  }

  var NAV = [["dashboard", "🏠 Dashboard"], ["calls", "📞 Calls"], ["calendar", "📅 Calendar"],
             ["messages", "✉ Messages"], ["knowledge", "🧠 Knowledge"], ["agent", "🎙 Agent setup"],
             ["phone", "☎ Phone"], ["analytics", "📈 Analytics"], ["billing", "💳 Billing"], ["settings", "⚙ Settings"]];
  var STAFF_OK = ["dashboard", "calls", "calendar", "messages", "analytics", "settings"];
  function appHTML() {
    var u = me();
    var nav = NAV.filter(function (n) { return !isStaff() || STAFF_OK.indexOf(n[0]) >= 0; });
    if (isStaff() && STAFF_OK.indexOf(section) < 0) section = "dashboard";
    var body = { dashboard: dashboardHTML, calls: callsHTML, calendar: calendarHTML, messages: messagesHTML,
      knowledge: knowledgeHTML, agent: agentHTML, phone: phoneHTML, analytics: analyticsHTML,
      billing: billingHTML, settings: settingsHTML }[section]();
    return '<div class="shell"><aside><span class="brand"><img src="assets/callora-logo.png" alt="">Callora</span>' +
      '<p class="ws">' + esc(state.business) + '</p><nav class="snav">' +
      nav.map(function (n) {
        return '<button data-section="' + n[0] + '"' + (section === n[0] ? ' class="active"' : "") + ">" + n[1] + "</button>";
      }).join("") + '</nav><div class="userbox"><b>' + esc(u.name) + "</b><br>" + esc(u.email) +
      "<br>Role: " + esc(u.role) + '<br><button class="mini" id="logout" style="margin-top:10px">Log out</button></div></aside>' +
      "<main>" + body + "</main>" +
      '<nav class="bottomtabs">' + nav.slice(0, 5).map(function (n) {
        return '<button data-section="' + n[0] + '"' + (section === n[0] ? ' class="active"' : "") + ">" +
          n[1].split(" ").slice(1).join(" ") + "</button>"; }).join("") + "</nav></div>";
  }
  function bindApp() {
    document.querySelectorAll("[data-section]").forEach(function (b) {
      b.onclick = function () { section = b.getAttribute("data-section"); render(); window.scrollTo(0, 0); };
    });
    var logout = document.getElementById("logout");
    if (logout) logout.onclick = function () {
      state.sessionUserId = null; save(); view = "landing"; render(); toast("Logged out.");
    };
    bindCallPanel();
    var cs = document.getElementById("call-search");
    if (cs) cs.oninput = function () { callSearch = cs.value; render();
      var n = document.getElementById("call-search"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
    var cf = document.getElementById("call-filter");
    if (cf) cf.onchange = function () { callFilter = cf.value; render(); };
    document.querySelectorAll("[data-open-call]").forEach(function (b) {
      b.onclick = function () { selectedCall = b.getAttribute("data-open-call"); render(); };
    });
    var play = document.getElementById("play-rec");
    if (play) play.onclick = function () {
      var el = document.getElementById("play-state"); var s = 0;
      el.textContent = "Playing simulated recording… 0:00";
      var iv = setInterval(function () { s++; el.textContent = "Playing simulated recording… 0:" + String(s).padStart(2, "0");
        if (s >= 5) { clearInterval(iv); el.textContent = "Recording finished (simulated)."; } }, 600);
    };
    var saveCall = document.getElementById("save-call");
    if (saveCall) saveCall.onclick = function () {
      var c = state.calls.find(function (x) { return x.id === selectedCall; });
      c.tags = document.getElementById("call-tags").value.split(",").map(function (x) { return x.trim(); }).filter(Boolean);
      c.assignee = document.getElementById("call-assign").value;
      c.notes = document.getElementById("call-notes").value; save(); toast("Call updated.");
    };
    var cb = document.getElementById("callback-call");
    if (cb) cb.onclick = function () {
      var c = state.calls.find(function (x) { return x.id === selectedCall; });
      state.tasks.unshift({ id: uid("t"), text: "Call back " + c.caller + " (" + c.number + ")", done: false, due: "Today" });
      save(); toast("Callback task created.");
    };
    document.querySelectorAll("[data-cal]").forEach(function (b) {
      b.onclick = function () { calMode = b.getAttribute("data-cal"); render(); };
    });
    function appt(id) { return state.appointments.find(function (a) { return a.id === id; }); }
    document.querySelectorAll("[data-resched]").forEach(function (b) { b.onclick = function () {
      var a = appt(b.getAttribute("data-resched"));
      a.when = new Date(new Date(a.when).getTime() + 864e5).toISOString(); a.status = "booked"; save(); render();
      toast("Rescheduled to " + D.fmtWhen(a.when) + "."); }; });
    document.querySelectorAll("[data-cancel]").forEach(function (b) { b.onclick = function () {
      appt(b.getAttribute("data-cancel")).status = "cancelled"; save(); render(); toast("Appointment cancelled."); }; });
    document.querySelectorAll("[data-noshow]").forEach(function (b) { b.onclick = function () {
      appt(b.getAttribute("data-noshow")).status = "no-show"; save(); render(); toast("Marked no-show."); }; });
    var mb = document.getElementById("manual-book");
    if (mb) mb.onsubmit = function (e) { e.preventDefault(); var fd = new FormData(mb);
      state.appointments.push({ id: uid("a"), patient: String(fd.get("patient")), service: String(fd.get("service")),
        staff: String(fd.get("staff")), when: new Date(String(fd.get("when"))).toISOString(), status: "booked", source: "Manual" });
      save(); render(); toast("Appointment added."); };
    document.querySelectorAll("[data-msg-done]").forEach(function (b) { b.onclick = function () {
      state.messages.find(function (m) { return m.id === b.getAttribute("data-msg-done"); }).done = true;
      save(); render(); }; });
    document.querySelectorAll("[data-task]").forEach(function (b) { b.onchange = function () {
      state.tasks.find(function (t) { return t.id === b.getAttribute("data-task"); }).done = b.checked; save(); }; });
    document.querySelectorAll("[data-kb-del]").forEach(function (b) { b.onclick = function () {
      state.kb = state.kb.filter(function (k) { return k.id !== b.getAttribute("data-kb-del"); }); save(); render(); }; });
    var kbf = document.getElementById("kb-form");
    if (kbf) kbf.onsubmit = function (e) { e.preventDefault(); var fd = new FormData(kbf);
      state.kb.unshift({ id: uid("k"), title: String(fd.get("title")), source: "Manual Q&A", text: String(fd.get("text")) });
      save(); render(); toast("Added to knowledge base."); };
    document.querySelectorAll(".teach-form").forEach(function (f) { f.onsubmit = function (e) {
      e.preventDefault();
      var u = state.unanswered.find(function (x) { return x.id === f.getAttribute("data-id"); });
      var ans = new FormData(f).get("answer");
      state.kb.unshift({ id: uid("k"), title: u.question, source: "Taught answer", text: String(ans) });
      state.unanswered = state.unanswered.filter(function (x) { return x.id !== u.id; });
      save(); render(); toast("Taught — Cora will answer this next time."); }; });
    var siteForm = document.getElementById("site-form");
    if (siteForm) siteForm.onsubmit = function (e) {
      e.preventDefault();
      var url = String(new FormData(siteForm).get("url"));
      var msgEl = document.getElementById("site-msg");
      msgEl.innerHTML = "<p>Reading website…</p>";
      fetch("/.netlify/functions/crawl", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url }) })
        .then(function (r) { if (!r.ok) throw new Error("crawl failed"); return r.json(); })
        .then(function (data) {
          var pages = data.pages || [];
          if (!pages.length) throw new Error("no pages");
          pages.forEach(function (p) {
            state.kb.unshift({ id: uid("k"), title: p.title || p.url, source: p.url,
              text: String(p.text || "").slice(0, 1200) });
          });
          save(); render(); toast("Imported " + pages.length + " page(s) into knowledge base.");
        })
        .catch(function () {
          msgEl.innerHTML = '<div class="err">Website import needs the deployed Netlify site (server function). ' +
            "Locally it cannot fetch other sites. Paste the text in Add Q&A instead, or deploy and retry.</div>";
        });
    };
    function askKb(q) {
      var out = document.getElementById("kb-a"); if (!out || !q) return;
      var hit = D.searchKb(state.kb, q);
      out.innerHTML = hit ? "<p>" + esc(hit.entry.text) + '<br><b style="color:var(--coral-d)">Source: ' +
        esc(hit.entry.title) + " · " + esc(hit.entry.source) + "</b></p>"
        : "<p>I do not know that yet. It has been added to the teach-the-AI queue.</p>";
      if (!hit) { state.unanswered.unshift({ id: uid("u"), question: q, when: new Date().toISOString() }); save(); }
      speak(hit ? hit.entry.text : "I do not know that yet.");
    }
    var kbAsk = document.getElementById("kb-ask");
    if (kbAsk) kbAsk.onclick = function () { askKb(document.getElementById("kb-q").value.trim()); };
    var kbMic = document.getElementById("kb-mic");
    if (kbMic) kbMic.onclick = function () {
      var Ctor = recognitionCtor();
      if (!Ctor) { toast("Listening not supported in this browser — type instead."); return; }
      var r = new Ctor(); r.lang = state.settings.language; r.interimResults = true;
      r.onresult = function (ev) {
        var finalText = "", interim = "";
        for (var i = ev.resultIndex; i < ev.results.length; i++) {
          if (ev.results[i].isFinal) finalText += ev.results[i][0].transcript;
          else interim += ev.results[i][0].transcript;
        }
        document.getElementById("kb-q").value = finalText || interim;
        if (finalText.trim()) askKb(finalText.trim());
      };
      r.onerror = function () { toast("Microphone permission denied or unavailable — type instead."); };
      try { r.start(); toast("Listening… ask your question."); } catch (e) { toast("Could not start microphone."); }
    };
    var agentForm = document.getElementById("agent-form");
    if (agentForm) agentForm.onsubmit = function (e) { e.preventDefault(); var fd = new FormData(agentForm);
      var s = state.settings;
      s.agentName = String(fd.get("agentName")); s.voice = String(fd.get("voice"));
      s.tone = String(fd.get("tone")); s.language = String(fd.get("language"));
      s.hours = String(fd.get("hours")); s.greeting = String(fd.get("greeting"));
      s.guardrails = String(fd.get("guardrails"));
      ["answer", "booking", "reschedule", "messages", "transfer"].forEach(function (k) {
        s.skills[k] = !!fd.get("skill-" + k); });
      save(); toast("Agent setup saved — demo call will use it now."); };
    var numForm = document.getElementById("number-form");
    if (numForm) numForm.onsubmit = function (e) { e.preventDefault();
      var area = String(new FormData(numForm).get("area")).split(" ")[0];
      state.settings.phoneNumber = "+1 (" + area + ") 555-0" + Math.floor(100 + Math.random() * 900);
      save(); render(); toast("New simulated number provisioned: " + state.settings.phoneNumber); };
    var spam = document.getElementById("spam-block");
    if (spam) spam.onchange = function () { state.settings.spamBlock = spam.checked; save(); };
    var vm = document.getElementById("voicemail");
    if (vm) vm.onchange = function () { state.settings.voicemail = vm.checked; save(); };
    var test = document.getElementById("test-call");
    if (test) test.onclick = function () { section = "dashboard"; render();
      setTimeout(startCall, 60); toast("Test call started on dashboard."); };
    document.querySelectorAll("[data-plan]").forEach(function (b) { b.onclick = function () {
      state.settings.plan = b.getAttribute("data-plan"); save(); render();
      toast("Plan switched to " + state.settings.plan + " (simulated payment)."); }; });
    var profile = document.getElementById("profile-form");
    if (profile) profile.onsubmit = function (e) { e.preventDefault(); var fd = new FormData(profile);
      me().name = String(fd.get("name")); state.business = String(fd.get("business")); save(); render();
      toast("Profile saved."); };
    var pwf = document.getElementById("pw-form");
    if (pwf) pwf.onsubmit = function (e) { e.preventDefault(); var fd = new FormData(pwf);
      hashPw(String(fd.get("current"))).then(function (curHash) {
        var u = me();
        if (u.pw !== curHash && u.pw !== "demo") {
          document.getElementById("pw-msg").innerHTML = '<div class="err">Current password is wrong.</div>'; return;
        }
        hashPw(String(fd.get("next"))).then(function (nextHash) {
          u.pw = nextHash; save();
          document.getElementById("pw-msg").innerHTML = '<div class="ok">Password changed.</div>';
        });
      }); };
    var reset = document.getElementById("reset-demo");
    if (reset) reset.onclick = function () {
      var users = state.users, session = state.sessionUserId;
      state = D.seed(); state.users = users; state.sessionUserId = session;
      ensureDemoUsers(); save(); render(); toast("Demo data reset."); };
  }

  function initReveal() {
    var els = document.querySelectorAll(".reveal:not(.in)");
    function countUp(el) {
      var target = Number(el.getAttribute("data-count") || 0), t0 = null;
      function step(ts) {
        if (!t0) t0 = ts;
        var k = Math.min(1, (ts - t0) / 1100);
        el.textContent = Math.round(target * (1 - Math.pow(1 - k, 3)));
        if (k < 1) requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    }
    if (typeof IntersectionObserver !== "function") {
      els.forEach(function (el) { el.classList.add("in"); });
      document.querySelectorAll("[data-count]").forEach(countUp);
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          en.target.classList.add("in");
          en.target.querySelectorAll("[data-count]").forEach(countUp);
          io.unobserve(en.target);
        }
      });
    }, { threshold: 0.16 });
    els.forEach(function (el) { io.observe(el); });
  }

  function render() {
    var app = document.getElementById("app");
    if (view === "app" && !me()) view = "auth";
    if (view === "landing") {
      app.innerHTML = landingHTML();
      document.querySelectorAll("[data-go]").forEach(function (b) {
        b.onclick = function () { authMode = b.getAttribute("data-go"); view = "auth"; render(); window.scrollTo(0, 0); };
      });
      var hero = document.getElementById("hero-call");
      if (hero) hero.onclick = function () {
        document.getElementById("callpanel").scrollIntoView({ behavior: "smooth", block: "center" });
        startCall();
      };
      bindCallPanel();
      initReveal();
    } else if (view === "auth") {
      app.innerHTML = authHTML(); bindAuth();
    } else {
      app.innerHTML = appHTML(); bindApp();
    }
  }
  save();
  render();
})();
