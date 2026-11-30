/* Civium Estate — Listings Manager: "Website" and "More" tabs
 * Edits the JSON files that drive the public site (data/site.json, data/contact.json, data/areas.json)
 * through the same atomic-commit flow as listings. A GitHub Action then rebuilds the pages
 * (see tools/bake.mjs and tools/build-pages.mjs), so changes appear on the site in ~1–2 minutes.
 */
(() => {
  "use strict";
  const A = window.CiviumAdmin; if (!A) return;
  const { $, esc, toast, busy, show, gh, sleep } = A;

  const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const DATA_FILES = ["data/properties.json", "data/site.json", "data/contact.json", "data/areas.json"];
  const LIVE_NOTE = "Saved. The website updates in about 1–2 minutes.";

  // ───────────────────────── tiny path helpers ─────────────────────────
  const getAt = (o, path) => path.split(".").reduce((a, k) => (a == null ? a : a[k]), o);
  function setAt(o, path, v) {
    const ks = path.split("."); let cur = o;
    ks.slice(0, -1).forEach((k, i) => { if (cur[k] == null || typeof cur[k] !== "object") cur[k] = /^\d+$/.test(ks[i + 1]) ? [] : {}; cur = cur[k]; });
    cur[ks[ks.length - 1]] = v;
  }
  const clone = o => JSON.parse(JSON.stringify(o == null ? null : o));
  const digits = s => String(s || "").replace(/\D/g, "");

  // ───────────────────────── data layer (multi-file atomic commit) ─────────────────────────
  async function readAt(ref, path) {
    try {
      const f = await gh("/contents/" + path + "?ref=" + encodeURIComponent(ref));
      const text = f.content ? A.b64ToText(f.content) : A.b64ToText((await gh("/git/blobs/" + f.sha)).content);
      return JSON.parse(text);
    } catch (e) { if (e.status === 404) return null; throw e; }
  }
  async function headRef() { return (await gh("/git/ref/heads/" + encodeURIComponent(A.getCfg().branch))).object.sha; }

  /** edits: [{path, apply(doc)->doc}]; uploads: [{path, blob}]. One commit, retried once on a race. */
  async function publishData({ edits, uploads = [], message }) {
    const cfg = A.getCfg();
    for (let attempt = 0; attempt < 2; attempt++) {
      const headSha = await headRef();
      const head = await gh("/git/commits/" + headSha);
      const tree = [];
      for (const u of uploads) {
        const b = await gh("/git/blobs", { method: "POST", body: JSON.stringify({ content: await A.blobToB64(u.blob), encoding: "base64" }) });
        tree.push({ path: u.path, mode: "100644", type: "blob", sha: b.sha });
      }
      let changed = uploads.length > 0;
      for (const ed of edits) {
        const before = await readAt(headSha, ed.path);
        const after = ed.apply(clone(before) || {});
        if (JSON.stringify(after) !== JSON.stringify(before)) {
          changed = true;
          tree.push({ path: ed.path, mode: "100644", type: "blob", content: JSON.stringify(after, null, 2) + "\n" });
        }
      }
      if (!changed) return false;
      const nt = await gh("/git/trees", { method: "POST", body: JSON.stringify({ base_tree: head.tree.sha, tree }) });
      const commit = await gh("/git/commits", { method: "POST", body: JSON.stringify({ message, tree: nt.sha, parents: [headSha] }) });
      try {
        await gh("/git/refs/heads/" + encodeURIComponent(cfg.branch), { method: "PATCH", body: JSON.stringify({ sha: commit.sha }) });
      } catch (e) {
        if (e.status === 422 && attempt === 0) { await sleep(800); continue; }
        throw e;
      }
      return true;
    }
    throw new Error("Could not save because the site was changing at the same time. Please try again.");
  }

  // ───────────────────────── section definitions ─────────────────────────
  // roots: where in which file each part of the section lives. Field keys are paths inside {rootKey: value}.
  const SITE = "data/site.json", CONTACT = "data/contact.json";
  const T = (k, l, extra = {}) => ({ t: "text", k, l, ...extra });
  const TA = (k, l, extra = {}) => ({ t: "area", k, l, ...extra });
  const IMG = (k, l, extra = {}) => ({ t: "image", k, l, ...extra });
  const TOG = (k, l) => ({ t: "toggle", k, l });
  const LIST = (k, l, item, extra = {}) => ({ t: "list", k, l, item, ...extra });
  const SIMPLE = (k, l, extra = {}) => ({ t: "simple", k, l, ...extra });
  const GROUP = (l, fields, extra = {}) => ({ t: "group", l, fields, ...extra });

  const SECTIONS = [
    // ── Business ──
    {
      id: "business", group: "Business", icon: "📞", title: "Contact & business info",
      sub: "Phone, email, address, opening hours, social links",
      note: "Shown in the header, footer, contact section, WhatsApp button, Google data and every listing page.",
      roots: [{ key: "contact", file: CONTACT, at: ["contact"] }, { key: "seo", file: SITE, at: ["seo"] }],
      fields: [
        GROUP("Reach us", [
          { t: "tel", k: "contact.phone", l: "Phone number *", ph: "+91 62907 81373", req: true, hint: "Write it the way you want it shown. The WhatsApp and call links are made from it automatically." },
          { t: "email", k: "contact.email", l: "Email *", req: true }
        ]),
        GROUP("Office address", [
          T("contact.address.line1", "Line 1 *", { ph: "Unit-1703, Sidco Global Tower", req: true }),
          T("contact.address.line2", "Line 2", { ph: "CN-8/2, Salt Lake Sector V, Kolkata - 700091" }),
          T("contact.address.line3", "Line 3", { ph: "West Bengal, India" }),
          GROUP("Address details for Google (optional)", [
            T("seo.streetAddress", "Street address (no city / PIN)"), T("seo.locality", "City"), T("seo.region", "State"), T("seo.postalCode", "PIN code"),
            { t: "number", k: "seo.latitude", l: "Latitude", step: "any" }, { t: "number", k: "seo.longitude", l: "Longitude", step: "any" },
            T("seo.mapsQuery", "Google Maps search text", { ph: "Sidco Global Tower Salt Lake Sector V Kolkata" })
          ], { adv: true })
        ]),
        GROUP("Opening hours", [
          LIST("contact.hoursRows", "Hours", [
            { t: "select", k: "from", l: "From day", opts: DAYS }, { t: "select", k: "to", l: "To day (blank = same day)", opts: ["", ...DAYS] },
            { t: "time", k: "open", l: "Opens" }, { t: "time", k: "close", l: "Closes" }
          ], { sum: r => `${r.from || "?"}${r.to ? " – " + r.to : ""}: ${r.open || "?"} – ${r.close || "?"}`, add: { from: "Monday", to: "Saturday", open: "10:00", close: "19:00" }, addLabel: "＋ Add hours" })
        ]),
        GROUP("Social links (leave blank to hide)", [
          { t: "url", k: "contact.social.instagram", l: "Instagram" }, { t: "url", k: "contact.social.facebook", l: "Facebook" },
          { t: "url", k: "contact.social.linkedin", l: "LinkedIn" }, { t: "url", k: "contact.social.youtube", l: "YouTube" },
          { t: "url", k: "contact.social.whatsapp", l: "WhatsApp link", hint: "Leave as is, or blank, to use the phone number." }
        ])
      ],
      before(W) {
        const c = W.contact; c.social = c.social || {}; c.address = c.address || {}; let d = digits(c.phone); if (d.startsWith("0")) d = d.replace(/^0+/, "");
        if (d.length === 10) d = "91" + d;
        c.phoneRaw = d ? "+" + d : "";
        if (!c.social.whatsapp || /^https:\/\/wa\.me\/\d*$/.test(c.social.whatsapp)) c.social.whatsapp = d ? "https://wa.me/" + d : "";
        Object.keys(c.social).forEach(k => { if (!c.social[k]) delete c.social[k]; });
        (c.hoursRows || []).forEach(r => { if (!r.to) r.to = ""; });
        if (c.hoursRows && c.hoursRows.length) {   // keep the old two-line fields in step for anything still reading them
          const t12 = t => { const [h, m] = String(t).split(":").map(Number); return `${h % 12 || 12}:${String(m || 0).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`; };
          const lines = c.hoursRows.map(r => `${r.from}${r.to ? " - " + r.to : ""}: ${t12(r.open)} - ${t12(r.close)}`);
          c.hours = { weekdays: lines[0] || "", weekend: lines[1] || "" };
        }
        if (!c.phone || !c.email || !c.address.line1) throw new Error("Phone, email and address line 1 are required.");
      }
    },
    {
      id: "brand", group: "Business", icon: "🎨", title: "Logo & brand",
      sub: "Logo, website icon, share image, business name",
      note: "Upload a PNG logo with a transparent background for best results.",
      roots: [{ key: "brand", file: SITE, at: ["brand"] }],
      preview: "brand",
      fields: [
        T("brand.name", "Business name *", { req: true }), T("brand.tagline", "Tagline (shown if the logo can't load)"),
        IMG("brand.logo", "Logo (header)", { max: 800, png: true, hint: "Wide logo with the name, about 3:1." }),
        IMG("brand.logoIcon", "Website icon (browser tab)", { max: 512, png: true, square: true, hint: "Square, at least 192×192." }),
        IMG("brand.appleIcon", "Phone home-screen icon", { max: 180, png: true, square: true, hint: "Square, 180×180 is ideal." }),
        IMG("brand.ogImage", "Share image (WhatsApp / Facebook previews)", { max: 1200, wide: true, hint: "1200×630 looks best. Shown when the website link is shared." })
      ]
    },

    // ── Home page ──
    {
      id: "hero", group: "Home page", icon: "🌆", title: "Top banner",
      sub: "Main headline, subtitle, buttons, background photo", roots: [{ key: "hero", file: SITE, at: ["hero"] }],
      fields: [
        T("hero.title", "Headline *", { req: true, hint: "Contains your main keyword, e.g. “Real Estate Broker in Kolkata”." }),
        TA("hero.subtitle", "Subtitle"),
        T("hero.button", "Button text (computer)"), T("hero.mobileButton1", "Button 1 (phone)"), T("hero.mobileButton2", "Button 2 (phone)"),
        IMG("hero.image", "Background photo", { max: 1920, wide: true, hint: "Leave empty to use the default photo. A dark overlay is added so text stays readable." })
      ]
    },
    {
      id: "services", group: "Home page", icon: "🧰", title: "Services",
      sub: "The cards under “How We Help You”", roots: [{ key: "services", file: SITE, at: ["services"] }],
      fields: [T("services.title", "Section heading"), LIST("services.items", "Services", [T("icon", "Emoji"), T("title", "Title"), TA("text", "Description")], { sum: r => `${r.icon || ""} ${r.title || "New service"}`, add: { icon: "🏠", title: "", text: "" }, addLabel: "＋ Add service" })]
    },
    {
      id: "why", group: "Home page", icon: "⭐", title: "Why choose us",
      sub: "The swipeable highlights", roots: [{ key: "why", file: SITE, at: ["why"] }],
      fields: [T("why.title", "Section heading"), LIST("why.items", "Highlights", [T("icon", "Emoji"), T("title", "Title"), TA("text", "Description")], { sum: r => `${r.icon || ""} ${r.title || "New highlight"}`, add: { icon: "✅", title: "", text: "" }, addLabel: "＋ Add highlight" })]
    },
    {
      id: "about", group: "Home page", icon: "👤", title: "About / founder",
      sub: "Founder photo, name, bio and badges", roots: [{ key: "about", file: SITE, at: ["about"] }],
      fields: [
        TOG("about.enabled", "Show this section"),
        IMG("about.photo", "Photo", { max: 800, square: true }), T("about.photoAlt", "Photo description (for search engines)"),
        T("about.name", "Name"), T("about.role", "Role / title"), TA("about.bio", "Short bio"),
        SIMPLE("about.pills", "Badges (small labels)", { ph: "📋 RERA Registered", addLabel: "＋ Add badge" }),
        GROUP("Partner badge (e.g. Magicbricks)", [
          TOG("about.badge.enabled", "Show partner badge"), IMG("about.badge.logo", "Logo", { max: 128, png: true, square: true }),
          T("about.badge.title", "Title"), T("about.badge.subtitle", "Subtitle")
        ])
      ]
    },
    {
      id: "stats", group: "Home page", icon: "📊", title: "Numbers strip",
      sub: "“Trusted by …” counters", roots: [{ key: "stats", file: SITE, at: ["stats"] }],
      note: "These claims are public and Google may quote them. Keep them accurate.",
      fields: [T("stats.title", "Heading"), LIST("stats.items", "Numbers", [{ t: "number", k: "value", l: "Number" }, T("label", "Label")], { sum: r => `${r.value ?? ""} — ${r.label || "New"}`, add: { value: 0, label: "" }, addLabel: "＋ Add number" })]
    },
    {
      id: "testimonials", group: "Home page", icon: "💬", title: "Testimonials",
      sub: "Client quotes", roots: [{ key: "testimonials", file: SITE, at: ["testimonials"] }],
      note: "Only publish quotes from real clients who agreed.",
      fields: [T("testimonials.title", "Heading"), LIST("testimonials.items", "Quotes", [TA("quote", "What they said (no quote marks)"), T("author", "Name / description")], { sum: r => r.author || "New testimonial", add: { quote: "", author: "" }, addLabel: "＋ Add testimonial" })]
    },
    {
      id: "partners", group: "Home page", icon: "🏦", title: "Banks & builders",
      sub: "Partner logos that scroll across the page", roots: [{ key: "partners", file: SITE, at: ["partners"] }],
      note: "Logo: paste a web address of the logo/favicon, or upload a small image. The rates and taglines are public claims, so keep them current.",
      fields: [
        TOG("partners.enabled", "Show this section"),
        T("partners.eyebrow", "Small label"), T("partners.title", "Heading"), TA("partners.subtitle", "Subtitle"),
        T("partners.banksTab", "Banks tab name"), T("partners.buildersTab", "Builders tab name"),
        LIST("partners.banks", "Banks", [T("name", "Name"), IMG("logo", "Logo", { max: 128, png: true, square: true, urlToo: true }), T("tag", "Tagline")], { sum: r => r.name || "New bank", add: { name: "", logo: "", tag: "" }, addLabel: "＋ Add bank" }),
        LIST("partners.builders", "Builders", [T("name", "Name"), IMG("logo", "Logo", { max: 128, png: true, square: true, urlToo: true }), T("tag", "Tagline")], { sum: r => r.name || "New builder", add: { name: "", logo: "", tag: "" }, addLabel: "＋ Add builder" }),
        T("partners.ctaText", "Bottom text"), T("partners.ctaButton", "Bottom button")
      ]
    },
    {
      id: "footer", group: "Home page", icon: "🦶", title: "Footer, RERA & WhatsApp",
      sub: "Footer text, RERA number, chat button message", roots: [{ key: "footer", file: SITE, at: ["footer"] }],
      note: "Phone, email, address and social icons in the footer come from “Contact & business info”.",
      fields: [
        TA("footer.about", "About text"),
        SIMPLE("footer.services", "Services list", { addLabel: "＋ Add service" }), SIMPLE("footer.areas", "Areas we serve", { addLabel: "＋ Add area" }),
        GROUP("RERA registration", [TOG("footer.reraEnabled", "Show RERA strip"), T("footer.reraTitle", "Title"), T("footer.reraSub", "Subtitle"), T("footer.reraLabel", "Label"), T("footer.reraNumber", "Registration number")]),
        GROUP("WhatsApp chat button", [TA("footer.whatsappMessage", "Pre-filled message"), T("footer.whatsappLabel", "Button label")]),
        T("footer.copyright", "Copyright line (after the year and name)")
      ]
    },

    // ── Search & sharing ──
    {
      id: "seo", group: "Search & sharing", icon: "🔍", title: "Google & sharing text",
      sub: "Page title and description shown on Google and WhatsApp", roots: [{ key: "seo", file: SITE, at: ["seo"] }],
      preview: "google",
      fields: [
        T("seo.title", "Page title *", { max: 60, req: true, hint: "Keep under 60 characters. Put “real estate broker in Kolkata” near the start." }),
        TA("seo.description", "Description *", { max: 155, req: true, hint: "Keep under 155 characters. Include your phone number." }),
        T("seo.ogTitle", "Title when shared on WhatsApp/Facebook"), TA("seo.ogDescription", "Description when shared"),
        GROUP("More search details", [
          TA("seo.twitterDescription", "Short share description"), T("seo.ogImageAlt", "Share image description"),
          TA("seo.businessDescription", "Business description (for Google)"), T("seo.priceRange", "Price range symbol", { ph: "₹₹₹" }),
          SIMPLE("seo.areasServed", "Areas you serve (Google)", { addLabel: "＋ Add area" }), SIMPLE("seo.knowsAbout", "Specialities (Google)", { addLabel: "＋ Add speciality" })
        ], { adv: true })
      ]
    },
    {
      id: "areas", group: "Search & sharing", icon: "🗺️", title: "Area page descriptions",
      sub: "Intro text for each “Flats in …” area page", special: "areas",
      note: "Each area with a live listing gets its own page. A real paragraph about the area (transport, schools, price range, why people buy there) helps it rank. Leave blank to use the automatic text.",
      roots: [{ key: "areas", file: "data/areas.json", at: [] }],
      fields: [LIST("areas.rows", "Areas", [{ t: "areaSelect", k: "key", l: "Area" }, TA("intro", "Description", { rows: 6 })], { sum: r => A.LOCATIONS[r.key] || r.key || "New area", add: { key: "", intro: "" }, addLabel: "＋ Add area description" })],
      toW: doc => ({ areas: { rows: Object.entries(doc || {}).map(([key, v]) => ({ key, intro: (v && v.intro) || "" })) } }),
      fromW: (W, doc) => { const out = {}; (W.areas.rows || []).forEach(r => { if (r.key) { out[r.key] = { ...(doc && doc[r.key] || {}), intro: r.intro }; if (!r.intro) delete out[r.key].intro; } }); return out; }
    }
  ];

  // ───────────────────────── hub ─────────────────────────
  function renderHub() {
    const groups = [...new Set(SECTIONS.map(s => s.group))];
    $("siteHub").innerHTML = groups.map(g => `<div class="hub-group">${esc(g)}</div><div class="hub">${SECTIONS.filter(s => s.group === g).map(s =>
      `<button class="tile" data-sec="${s.id}"><span class="ti">${s.icon}</span><span><b>${esc(s.title)}</b><small>${esc(s.sub)}</small></span><span class="go">›</span></button>`).join("")}</div>`).join("");
  }

  // ───────────────────────── editor ─────────────────────────
  const E = { sec: null, W: null, docs: null, pending: new Map(), previews: new Map(), dirty: false };
  const imgUrl = src => !src ? "" : E.previews.get(src) || (/^(https?:|data:|blob:)/i.test(src) ? src : "../" + String(src).replace(/^\/+/, ""));

  async function openSection(id) {
    const sec = SECTIONS.find(s => s.id === id); if (!sec) return;
    busy(true, "Loading…");
    try {
      const headSha = await headRef();
      const docs = {};
      for (const r of sec.roots) if (!(r.file in docs)) docs[r.file] = (await readAt(headSha, r.file)) || {};
      E.sec = sec; E.docs = docs; E.pending = new Map(); E.previews = new Map(); E.dirty = false;
      if (sec.toW) E.W = sec.toW(docs[sec.roots[0].file]);
      else { E.W = {}; sec.roots.forEach(r => { E.W[r.key] = clone(getAt(docs[r.file], r.at.join(".")) || {}) ; }); }
      ensureShape(sec.fields);
      $("edTitle").textContent = sec.title;
      const note = $("edNote"); note.hidden = !sec.note; note.textContent = sec.note || "";
      renderEditor(); show("viewEditor");
    } catch (e) { toast(e.message, true); } finally { busy(false); }
  }

  // make sure lists/objects exist so inputs always have somewhere to write
  function ensureShape(fields) {
    fields.forEach(f => {
      if (f.t === "group") return ensureShape(f.fields);
      if (f.t === "list" || f.t === "simple") { if (!Array.isArray(getAt(E.W, f.k))) setAt(E.W, f.k, []); }
    });
  }

  const val = k => getAt(E.W, k);
  function fieldHTML(f, base) {
    if (f.t === "group") {
      const inner = f.fields.map(x => fieldHTML(x, base)).join("");
      return f.adv ? `<details class="advanced"><summary>${esc(f.l)}</summary>${inner}</details>` : `<div class="ed-group"><h4>${esc(f.l)}</h4>${inner}</div>`;
    }
    const key = base ? base + "." + f.k : f.k, v = getAt(E.W, key);
    const id = "f_" + key.replace(/\./g, "_");
    const hint = f.hint ? `<p class="hint">${esc(f.hint)}</p>` : "";
    const cnt = f.max ? `<span class="cnt" data-cnt="${esc(key)}" data-max="${f.max}"></span>` : "";
    switch (f.t) {
      case "group": {
        const inner = f.fields.map(x => fieldHTML(x, base)).join("");
        return f.adv ? `<details class="advanced"><summary>${esc(f.l)}</summary>${inner}</details>` : `<div class="ed-group"><h4>${esc(f.l)}</h4>${inner}</div>`;
      }
      case "toggle": return `<label class="check"><input type="checkbox" data-p="${esc(key)}" ${v !== false && v != null ? "checked" : ""}> ${esc(f.l)}</label>`;
      case "area": return `<label class="field"><span>${esc(f.l)}${cnt}</span><textarea data-p="${esc(key)}" rows="${f.rows || 3}" ${f.ph ? `placeholder="${esc(f.ph)}"` : ""}>${esc(v ?? "")}</textarea></label>${hint}`;
      case "select": return `<label class="field"><span>${esc(f.l)}</span><select data-p="${esc(key)}">${f.opts.map(o => `<option value="${esc(o)}" ${o === (v ?? "") ? "selected" : ""}>${esc(o || "—")}</option>`).join("")}</select></label>`;
      case "areaSelect": {
        const opts = Object.entries(A.LOCATIONS);
        if (v && !A.LOCATIONS[v]) opts.push([v, v]);
        return `<label class="field"><span>${esc(f.l)}</span><select data-p="${esc(key)}"><option value="">Choose…</option>${opts.map(([k, l]) => `<option value="${esc(k)}" ${k === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
      }
      case "image": return imageHTML(f, key, v, id);
      case "list": return listHTML(f, key);
      case "simple": return simpleHTML(f, key);
      default: {
        const type = { text: "text", url: "url", email: "email", tel: "tel", number: "number", time: "time" }[f.t] || "text";
        const extra = (f.t === "number" ? ` inputmode="decimal" step="${f.step || "1"}"` : "") + (f.ph ? ` placeholder="${esc(f.ph)}"` : "") + (type === "url" || type === "email" ? ` autocapitalize="off"` : "");
        return `<label class="field"><span>${esc(f.l)}${cnt}</span><input id="${id}" type="${type}" data-p="${esc(key)}" value="${esc(v ?? "")}"${extra}></label>${hint}`;
      }
    }
  }
  function imageHTML(f, key, v, id) {
    return `<div class="img-field" data-img="${esc(key)}"><div class="imgprev ${f.wide ? "wide" : ""}" style="background-image:url('${esc(imgUrl(v)).replace(/'/g, "%27")}')"></div>
      <div><label class="btn btn-secondary btn-sm file-btn">📷 ${v ? "Change" : "Choose"} ${esc(f.l.replace(/ \(.*/, "").toLowerCase())}<input type="file" accept="image/*" hidden data-file="${esc(key)}" data-max="${f.max || 1200}" data-png="${f.png ? 1 : 0}"></label>
      ${v ? `<button type="button" class="btn btn-ghost btn-sm" data-clear="${esc(key)}">Remove</button>` : ""}
      <small>${esc(f.l)}${f.hint ? " — " + esc(f.hint) : ""}</small>
      ${f.urlToo ? `<input type="url" data-p="${esc(key)}" value="${/^https?:/.test(v || "") ? esc(v) : ""}" placeholder="…or paste a web address of the logo" style="margin-top:8px;min-height:40px">` : ""}</div></div>`;
  }
  function listHTML(f, key) {
    const arr = getAt(E.W, key) || [];
    const items = arr.map((it, i) => {
      const inner = f.item.map(x => fieldHTML(x, `${key}.${i}`)).join("");
      return `<details class="ed-item" data-list="${esc(key)}" data-i="${i}"><summary><span class="ed-sum">${esc(f.sum ? f.sum(it) : "Item " + (i + 1))}</span><span class="muted">▾</span></summary>${inner}
        <div class="ed-item-ctl"><button type="button" data-op="up" ${i === 0 ? "disabled" : ""}>⬆ Up</button><button type="button" data-op="down" ${i === arr.length - 1 ? "disabled" : ""}>⬇ Down</button><button type="button" data-op="del" class="danger">🗑 Remove</button></div></details>`;
    }).join("");
    return `<div class="field"><span class="muted" style="font-size:.85rem">${esc(f.l)}</span></div><div class="ed-list" data-listbox="${esc(key)}">${items || '<p class="hint">Nothing here yet.</p>'}</div>
      <button type="button" class="btn btn-secondary btn-block" data-add="${esc(key)}" style="margin-bottom:14px">${esc(f.addLabel || "＋ Add")}</button>`;
  }
  function simpleHTML(f, key) {
    const arr = getAt(E.W, key) || [];
    return `<div class="field"><span class="muted" style="font-size:.85rem">${esc(f.l)}</span></div><div data-simplebox="${esc(key)}">${arr.map((v, i) =>
      `<div class="ed-simple" data-sl="${esc(key)}" data-i="${i}"><input data-p="${esc(key)}.${i}" value="${esc(v)}" ${f.ph ? `placeholder="${esc(f.ph)}"` : ""}><button type="button" data-op="up" ${i === 0 ? "disabled" : ""}>⬆</button><button type="button" data-op="down" ${i === arr.length - 1 ? "disabled" : ""}>⬇</button><button type="button" data-op="del" class="danger">✕</button></div>`).join("")}</div>
      <button type="button" class="btn btn-secondary btn-block" data-addsimple="${esc(key)}" style="margin-bottom:14px">${esc(f.addLabel || "＋ Add")}</button>`;
  }
  function previewHTML() {
    const s = E.sec;
    if (s.preview === "google") return `<div class="gprev" id="gprev"><div class="u">civiumestate.com</div><div class="t" id="gpT"></div><div class="d" id="gpD"></div></div>`;
    if (s.preview === "brand") return `<div class="brandprev" id="bprev"><img alt="" id="bpImg"><span class="muted" id="bpTxt"></span></div>`;
    return "";
  }
  function refreshPreview() {
    const s = E.sec; if (!s) return;
    if (s.preview === "google" && $("gpT")) { $("gpT").textContent = val("seo.title") || ""; $("gpD").textContent = val("seo.description") || ""; }
    if (s.preview === "brand" && $("bpImg")) { $("bpImg").src = imgUrl(val("brand.logo")); $("bpTxt").textContent = "How the header logo looks on the dark menu bar"; }
    document.querySelectorAll("[data-cnt]").forEach(el => { const n = String(val(el.dataset.cnt) ?? "").length, mx = +el.dataset.max; el.textContent = `${n}/${mx}`; el.classList.toggle("over", n > mx); });
  }
  function renderEditor() {
    $("edBody").innerHTML = previewHTML() + E.sec.fields.map(f => fieldHTML(f, "")).join("");
    refreshPreview();
  }

  // delegated events
  function wireEditor() {
    $("edBack").addEventListener("click", () => { if (!E.dirty || confirm("Leave without saving?")) { show("viewSite"); } });
    $("edReset").addEventListener("click", () => { if (!E.dirty || confirm("Throw away your edits and reload the saved values?")) openSection(E.sec.id); });
    $("edForm").addEventListener("submit", saveEditor);
    $("siteHub").addEventListener("click", e => { const b = e.target.closest("[data-sec]"); if (b) openSection(b.dataset.sec); });

    const body = $("edBody");
    const onInput = e => {
      const t = e.target; const p = t.dataset.p; if (!p) return;
      let v = t.type === "checkbox" ? t.checked : t.value;
      if (t.type === "number") v = t.value === "" ? "" : parseFloat(t.value);
      setAt(E.W, p, v); E.dirty = true; refreshPreview();
      const it = t.closest(".ed-item"); if (it) { const f = findList(it.dataset.list); if (f && f.sum) it.querySelector(".ed-sum").textContent = f.sum(getAt(E.W, it.dataset.list)[+it.dataset.i]); }
    };
    body.addEventListener("input", onInput); body.addEventListener("change", onInput);

    body.addEventListener("click", e => {
      const add = e.target.closest("[data-add]"), addS = e.target.closest("[data-addsimple]"), op = e.target.closest("[data-op]"), clr = e.target.closest("[data-clear]");
      if (add) { const f = findList(add.dataset.add); const arr = getAt(E.W, add.dataset.add); arr.push(clone(f.add || {})); E.dirty = true; renderEditor(); const last = [...document.querySelectorAll(`.ed-item[data-list="${CSS.escape(add.dataset.add)}"]`)].pop(); if (last) { last.open = true; last.scrollIntoView({ block: "center" }); } return; }
      if (addS) { getAt(E.W, addS.dataset.addsimple).push(""); E.dirty = true; renderEditor(); const ins = document.querySelectorAll(`[data-simplebox="${CSS.escape(addS.dataset.addsimple)}"] input`); if (ins.length) ins[ins.length - 1].focus(); return; }
      if (op) {
        const host = op.closest("[data-list],[data-sl]"); const key = host.dataset.list || host.dataset.sl, i = +host.dataset.i, arr = getAt(E.W, key);
        if (op.dataset.op === "del") { if (!confirm("Remove this?")) return; arr.splice(i, 1); }
        else { const j = op.dataset.op === "up" ? i - 1 : i + 1; if (arr[j] === undefined) return; [arr[i], arr[j]] = [arr[j], arr[i]]; }
        E.dirty = true; renderEditor(); return;
      }
      if (clr) { setAt(E.W, clr.dataset.clear, ""); E.dirty = true; renderEditor(); }
    });
    body.addEventListener("change", async e => {
      const inp = e.target.closest("input[data-file]"); if (!inp || !inp.files[0]) return;
      const key = inp.dataset.file; busy(true, "Preparing image…");
      try {
        const png = inp.dataset.png === "1", max = +inp.dataset.max;
        const blob = await A.shrinkImage(inp.files[0], max, 0.85, png);
        const base = (key.split(".").pop().replace(/\d+/g, "") || "img").toLowerCase().replace(/[^a-z]/g, "") || "img";
        const path = `images/site/${key.split(".")[0]}-${base}-${Date.now().toString(36)}.${png ? "png" : "jpg"}`;
        E.pending.set(path, blob); E.previews.set(path, URL.createObjectURL(blob));
        setAt(E.W, key, path); E.dirty = true; renderEditor();
      } catch (err) { toast("Could not use that image: " + err.message, true); } finally { busy(false); inp.value = ""; }
    });
  }
  function findList(key) {
    let found = null;
    const walk = fs => fs.forEach(f => { if (f.t === "group") walk(f.fields); else if (f.t === "list" && f.k === key.replace(/\.\d+.*$/, "")) found = f; });
    walk(E.sec.fields); return found;
  }

  // strip empty rows, trim strings
  function clean(v) {
    if (Array.isArray(v)) return v.map(clean).filter(x => !(x === "" || (x && typeof x === "object" && !Array.isArray(x) && Object.values(x).every(y => y === "" || y == null))));
    if (v && typeof v === "object") { const o = {}; Object.keys(v).forEach(k => { o[k] = clean(v[k]); }); return o; }
    return typeof v === "string" ? v.trim() : v;
  }

  async function saveEditor(e) {
    e.preventDefault(); const sec = E.sec;
    let W = clean(E.W);
    try {
      if (sec.before) sec.before(W);
      const need = []; const chk = fs => fs.forEach(f => { if (f.t === "group") chk(f.fields); else if (f.req && !getAt(W, f.k)) need.push(f.l.replace(" *", "")); }); chk(sec.fields);
      if (need.length) throw new Error("Please fill in: " + need.join(", "));
    } catch (err) { toast(err.message, true); return; }

    // only upload images that are still referenced
    const used = JSON.stringify(W); const uploads = [...E.pending].filter(([p]) => used.includes(p)).map(([path, blob]) => ({ path, blob }));
    const edits = [];
    if (sec.fromW) edits.push({ path: sec.roots[0].file, apply: doc => sec.fromW(W, doc) });
    else {
      const byFile = {}; sec.roots.forEach(r => { (byFile[r.file] = byFile[r.file] || []).push(r); });
      Object.entries(byFile).forEach(([file, rs]) => edits.push({ path: file, apply: doc => { rs.forEach(r => { const cur = getAt(doc, r.at.join(".")) || {}; setAt(doc, r.at.join("."), { ...cur, ...W[r.key] }); }); return doc; } }));
    }
    busy(true, "Publishing…");
    try {
      const changed = await publishData({ edits, uploads, message: `Website: update ${sec.title.toLowerCase()}` });
      E.dirty = false; toast(changed ? LIVE_NOTE : "Nothing changed."); show("viewSite");
    } catch (err) { toast(err.message, true); } finally { busy(false); }
  }

  // ───────────────────────── More tab ─────────────────────────
  async function renderMore() {
    const cfg = A.getCfg();
    $("moreBody").innerHTML = `
      <div class="ed-group"><h4>How this works</h4>
        <p class="hint" style="margin:0">Every save is stored safely and the website updates by itself in about 1–2 minutes. Nothing is ever lost — you can go back to an earlier version below.</p></div>
      <div class="ed-group"><h4>Version history</h4>
        <p class="hint">Recent changes to listings and website text. “Restore” brings the listings and all website text back to how they were at that moment (photos stay).</p>
        <div id="hist" class="hist"><p class="hint">Loading…</p></div></div>
      <div class="ed-group"><h4>Settings</h4>
        <label class="field"><span>AI helper address (optional)</span><input id="mWorker" type="url" value="${esc(cfg.worker || "")}" placeholder="https://civium-ai.yourname.workers.dev" autocapitalize="off"></label>
        <button id="mSave" class="btn btn-secondary btn-block">Save settings</button>
        <p class="hint" style="margin-top:12px">Signed in to <b>${esc(cfg.repo)}</b> (${esc(cfg.branch)}).</p>
        <button id="mOut" class="btn btn-danger btn-block">Sign out on this phone</button></div>`;
    $("mSave").onclick = () => { A.setCfg({ worker: $("mWorker").value.trim().replace(/\/+$/, "") }); toast("Settings saved."); };
    $("mOut").onclick = () => { if (confirm("Sign out? You'll need the access token to sign in again.")) A.logout(); };
    try {
      const cs = await gh(`/commits?sha=${encodeURIComponent(cfg.branch)}&path=data&per_page=15`);
      const rows = cs.filter(c => !/^Rebuild property pages/.test(c.commit.message));
      $("hist").innerHTML = rows.map((c, i) => `<div class="hist-row"><div><b>${esc(c.commit.message.split("\n")[0])}</b><small>${new Date(c.commit.author.date).toLocaleString()}</small></div>${i === 0 ? '<span class="tag on">Current</span>' : `<button class="btn btn-ghost btn-sm" data-restore="${c.sha}">Restore</button>`}</div>`).join("") || '<p class="hint">No history yet.</p>';
    } catch (e) { $("hist").innerHTML = `<p class="hint">Could not load history: ${esc(e.message)}</p>`; }
  }
  async function restore(sha) {
    if (!confirm("Restore listings and website text to this earlier version?\n\nYour current version stays in the history, so you can undo this.")) return;
    busy(true, "Restoring…");
    try {
      const old = {}; for (const p of DATA_FILES) old[p] = await readAt(sha, p);
      const edits = DATA_FILES.filter(p => old[p]).map(p => ({ path: p, apply: () => old[p] }));
      const changed = await publishData({ edits, message: "Restore earlier version of listings and website text" });
      toast(changed ? "Restored. " + LIVE_NOTE : "Already identical."); renderMore();
    } catch (e) { toast(e.message, true); } finally { busy(false); }
  }

  // ───────────────────────── boot ─────────────────────────
  A.onSite = renderHub;
  A.onMore = renderMore;
  A.onReady = renderHub;
  wireEditor();
  document.addEventListener("click", e => { const b = e.target.closest("[data-restore]"); if (b) restore(b.dataset.restore); });
  window.CiviumSite = { SECTIONS, publishData, readAt };
})();
