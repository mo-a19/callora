/* Callora seed data + answer engine.
   Fictional dental clinic demo data. Works in browser and Node (smoke tests). */
(function (root) {
  "use strict";
  function daysFromNow(n, h, m) {
    var d = new Date(); d.setDate(d.getDate() + n); d.setHours(h || 9, m || 0, 0, 0);
    return d.toISOString();
  }
  function seed() {
    return {
      business: "BrightSmile Dental Studio",
      users: [],
      sessionUserId: null,
      settings: {
        agentName: "Cora", voice: "Warm female", greeting: "Thanks for calling BrightSmile Dental Studio, this is Cora. How can I help?",
        tone: "Friendly", language: "en-US", hours: "Mon-Fri 8am-6pm, Sat 9am-2pm",
        skills: { answer: true, booking: true, reschedule: true, messages: true, transfer: true },
        guardrails: "Never invent prices. Never give medical advice. Transfer emergencies and angry callers to a human.",
        plan: "Growth", minutesUsed: 342, phoneNumber: "+1 (512) 555-0148", spamBlock: true, voicemail: true
      },
      staff: [
        { id: "s1", name: "Dr. Sarah Kim", role: "Dentist" },
        { id: "s2", name: "Dr. James Ortiz", role: "Dentist" },
        { id: "s3", name: "Maya Patel", role: "Hygienist" },
        { id: "s4", name: "Jordan Lee", role: "Receptionist" }
      ],
      services: [
        { id: "v1", name: "Cleaning", mins: 45, price: 120 },
        { id: "v2", name: "Checkup & X-ray", mins: 60, price: 180 },
        { id: "v3", name: "Whitening", mins: 60, price: 299 },
        { id: "v4", name: "Emergency visit", mins: 30, price: 95 }
      ],
      appointments: [
        { id: "a1", patient: "Alex Morgan", service: "Cleaning", staff: "Maya Patel", when: daysFromNow(1, 10), status: "booked", source: "AI call" },
        { id: "a2", patient: "Priya Nair", service: "Checkup & X-ray", staff: "Dr. Sarah Kim", when: daysFromNow(1, 13), status: "booked", source: "AI call" },
        { id: "a3", patient: "Tom Becker", service: "Whitening", staff: "Dr. James Ortiz", when: daysFromNow(2, 11), status: "booked", source: "Manual" },
        { id: "a4", patient: "Lena Fischer", service: "Cleaning", staff: "Maya Patel", when: daysFromNow(3, 9), status: "booked", source: "AI call" }
      ],
      calls: [
        { id: "c1", caller: "Alex Morgan", number: "+1 512 555 0111", when: daysFromNow(0, 9, 12), mins: 3.4, outcome: "booked", sentiment: "positive", summary: "Booked a cleaning for tomorrow morning. Asked about parking.", tags: ["booking"], notes: "", assignee: "Jordan Lee",
          transcript: [["ai", "Thanks for calling BrightSmile Dental Studio, this is Cora. How can I help?"], ["caller", "I need a cleaning appointment."], ["ai", "I have tomorrow at 10:00 AM with Maya Patel. Shall I book that?"], ["caller", "Yes please."], ["ai", "You're booked for Cleaning tomorrow at 10:00 AM. We will text a reminder."]] },
        { id: "c2", caller: "Priya Nair", number: "+1 512 555 0112", when: daysFromNow(0, 10, 3), mins: 2.1, outcome: "answered", sentiment: "positive", summary: "Asked if Delta Dental is accepted. Answered yes, PPO in-network.", tags: ["insurance"], notes: "", assignee: "Jordan Lee",
          transcript: [["caller", "Do you take Delta Dental?"], ["ai", "Yes, we are in-network with Delta Dental PPO and most major PPO plans."]] },
        { id: "c3", caller: "Sam Whitaker", number: "+1 512 555 0113", when: daysFromNow(-1, 16, 40), mins: 1.6, outcome: "message", sentiment: "neutral", summary: "Left a message asking Dr. Kim to call back about a crown quote.", tags: ["callback"], notes: "", assignee: "Dr. Sarah Kim",
          transcript: [["caller", "Please ask Dr. Kim to call me about my crown quote."], ["ai", "Of course, I have left that message with a callback task."]] },
        { id: "c4", caller: "Ruth Alvarez", number: "+1 512 555 0114", when: daysFromNow(-1, 11, 22), mins: 4.2, outcome: "transferred", sentiment: "urgent", summary: "Severe tooth pain since last night. Transferred to front desk as urgent.", tags: ["urgent"], notes: "", assignee: "Jordan Lee",
          transcript: [["caller", "My tooth hurts badly, I could not sleep."], ["ai", "I am sorry you are in pain. I am transferring you to our front desk right now as urgent."]] }
      ],
      messages: [
        { id: "m1", from: "Sam Whitaker", text: "Ask Dr. Kim to call back about crown quote.", priority: "normal", done: false, when: daysFromNow(-1, 16, 40) },
        { id: "m2", from: "Ruth Alvarez", text: "Urgent tooth pain — transferred, confirm emergency slot.", priority: "urgent", done: false, when: daysFromNow(-1, 11, 22) }
      ],
      tasks: [
        { id: "t1", text: "Call back Sam Whitaker about crown quote", done: false, due: "Today" },
        { id: "t2", text: "Confirm emergency slot for Ruth Alvarez", done: false, due: "Today" }
      ],
      kb: [
        { id: "k1", title: "Insurance & payment", source: "Clinic FAQ", text: "We are in-network with Delta Dental PPO, Cigna, Aetna and MetLife. We accept Visa, Mastercard, Amex and offer 0% payment plans over 6 months." },
        { id: "k2", title: "Opening hours & location", source: "Clinic FAQ", text: "BrightSmile Dental Studio is open Monday to Friday 8am to 6pm and Saturday 9am to 2pm. We are at 4210 Guadalupe Street, Austin, with free parking behind the building." },
        { id: "k3", title: "Prices", source: "Price list", text: "Cleaning is $120, checkup with X-ray is $180, whitening is $299 and an emergency visit is $95. Exact treatment quotes are confirmed after examination." },
        { id: "k4", title: "Cancellation policy", source: "Clinic policy", text: "Please give at least 24 hours notice to cancel or reschedule. Late cancellations may be charged $40." },
        { id: "k5", title: "New patients", source: "Clinic FAQ", text: "New patients are welcome. Please arrive 10 minutes early and bring your insurance card and photo ID." }
      ],
      unanswered: [
        { id: "u1", question: "Do you offer sedation for nervous patients?", when: daysFromNow(-1, 14, 5) }
      ],
      notifications: [
        { id: "n1", text: "New AI booking: Alex Morgan, Cleaning tomorrow 10:00 AM", when: daysFromNow(0, 9, 12), read: false },
        { id: "n2", text: "Urgent transfer: Ruth Alvarez, severe tooth pain", when: daysFromNow(-1, 11, 22), read: false }
      ]
    };
  }

  var STOP = { the:1, a:1, an:1, do:1, you:1, i:1, is:1, are:1, to:1, of:1, and:1, for:1, me:1, my:1, please:1, can:1, what:1, how:1 };
  function tokens(s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/)
      .filter(function (w) { return w.length > 2 && !STOP[w]; });
  }
  function searchKb(kb, question) {
    var q = tokens(question); var best = null, bestScore = 0;
    (kb || []).forEach(function (entry) {
      var hay = tokens(entry.title + " " + entry.text);
      var score = 0;
      q.forEach(function (w) { if (hay.indexOf(w) >= 0) score++; });
      if (score > bestScore) { bestScore = score; best = entry; }
    });
    return bestScore >= 1 ? { entry: best, score: bestScore } : null;
  }
  function detectIntent(text) {
    var t = String(text || "").toLowerCase();
    if (/(hurt|pain|emergency|bleeding|swollen|broken tooth|knocked)/.test(t)) return "emergency";
    if (/(human|person|receptionist|real person|agent please)/.test(t)) return "human";
    if (/(message|call me back|callback|tell dr|leave a)/.test(t)) return "message";
    if (/(book|appointment|cleaning|checkup|whitening|schedule|visit|slot|available)/.test(t)) return "booking";
    if (/(reschedule|cancel|move my)/.test(t)) return "reschedule";
    return "question";
  }
  function openSlots(state, serviceName) {
    var taken = {};
    state.appointments.filter(function (a) { return a.status === "booked"; })
      .forEach(function (a) { taken[new Date(a.when).toISOString().slice(0, 13)] = 1; });
    var slots = [], staffFor = { "Cleaning": "Maya Patel", "Whitening": "Dr. James Ortiz" };
    var staff = staffFor[serviceName] || "Dr. Sarah Kim";
    for (var d = 1; d <= 4 && slots.length < 4; d++) {
      [9, 11, 14, 16].forEach(function (h) {
        if (slots.length >= 4) return;
        var when = daysFromNow(d, h);
        if (!taken[when.slice(0, 13)]) slots.push({ when: when, staff: staff, service: serviceName || "Cleaning" });
      });
    }
    return slots;
  }
  function fmtWhen(iso) {
    var d = new Date(iso), now = new Date();
    var day = d.toDateString() === now.toDateString() ? "Today"
      : d.toDateString() === new Date(now.getTime() + 864e5).toDateString() ? "Tomorrow"
      : d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
    return day + " at " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  }

  var api = { seed: seed, searchKb: searchKb, detectIntent: detectIntent, openSlots: openSlots, fmtWhen: fmtWhen };
  root.CalloraData = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
