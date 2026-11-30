/**
 * Civium Estate — "bake" step
 *
 * Fills the marked blocks of index.html from data/site.json + data/contact.json:
 *     <!--@bake:NAME--> ... <!--@/bake:NAME-->
 * Everything between a pair of markers is regenerated, so DO NOT edit inside them by hand —
 * change the value in the Listings Manager (admin) or in data/site.json instead.
 * Anything outside the markers (forms, sell wizard, drawer, scripts) is left untouched.
 *
 * Used by tools/build-pages.mjs; can also be run alone:  node tools/bake.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const SITE = "https://civiumestate.com";

const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const abs = p => /^https?:/i.test(p) ? p : SITE + "/" + String(p || "").replace(/^\/+/, "");
const rel = p => /^https?:/i.test(p) ? p : String(p || "").replace(/^\/+/, "");
const list = v => Array.isArray(v) ? v : [];
const ICONS = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/social-icons.json"), "utf8"));
const SOCIAL = [["whatsapp", "WhatsApp"], ["instagram", "Instagram"], ["facebook", "Facebook"], ["linkedin", "LinkedIn"], ["youtube", "YouTube"]];

// ───────────────────────── block templates ─────────────────────────
const T = {};

T.head = (s, c) => {
  const b = s.brand || {}, q = s.seo || {};
  return `<title>${esc(q.title)}</title>
  <meta name="description" content="${esc(q.description)}">
  <meta name="author" content="${esc(b.name)}">
  <meta name="robots" content="index, follow, max-image-preview:large">
  <meta name="geo.region" content="IN-WB">
  <meta name="geo.placename" content="Kolkata, West Bengal, India">
  <link rel="canonical" href="${SITE}/">

  <!-- ═══ OPEN GRAPH (WhatsApp / Facebook / LinkedIn previews) ══ -->
  <meta property="og:type" content="website">
  <meta property="og:url" content="${SITE}/">
  <meta property="og:title" content="${esc(q.ogTitle)}">
  <meta property="og:description" content="${esc(q.ogDescription)}">
  <meta property="og:image" content="${esc(abs(b.ogImage))}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${esc(q.ogImageAlt)}">
  <meta property="og:site_name" content="${esc(b.name)}">
  <meta property="og:locale" content="en_IN">

  <!-- ═══ TWITTER CARD ══════════════════════════════════════════ -->
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(q.ogTitle)}">
  <meta name="twitter:description" content="${esc(q.twitterDescription)}">
  <meta name="twitter:image" content="${esc(abs(b.ogImage))}">

  <!-- ═══ FAVICON ═══════════════════════════════════════════════ -->
  <link rel="icon" type="image/png" href="${esc(rel(b.logoIcon))}">
  <link rel="apple-touch-icon" href="${esc(rel(b.appleIcon))}">`;
};

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export function schemaHours(c) {
  return list(c.hoursRows).map(r => {
    const a = DAYS.indexOf(r.from), z = DAYS.indexOf(r.to === "" || r.to == null ? r.from : r.to);
    if (a < 0 || z < 0) return null;
    const days = a <= z ? DAYS.slice(a, z + 1) : [...DAYS.slice(a), ...DAYS.slice(0, z + 1)];
    return { "@type": "OpeningHoursSpecification", dayOfWeek: days.length === 1 ? days[0] : days, opens: r.open, closes: r.close };
  }).filter(Boolean);
}
export function businessLD(s, c) {
  const b = s.brand || {}, q = s.seo || {};
  const same = SOCIAL.filter(([k]) => k !== "whatsapp").map(([k]) => (c.social || {})[k]).filter(Boolean);
  const digits = String(c.phoneRaw || c.phone || "").replace(/\D/g, "");
  const tel = digits.length > 10 ? `+${digits.slice(0, digits.length - 10)}-${digits.slice(-10)}` : digits;
  return {
    "@type": "RealEstateAgent", "@id": SITE + "/#business", name: b.name, url: SITE + "/",
    logo: { "@type": "ImageObject", url: abs(b.logo) },
    image: [abs(b.ogImage), abs(b.logo)],
    description: q.businessDescription, telephone: tel, email: c.email,
    address: { "@type": "PostalAddress", streetAddress: q.streetAddress, addressLocality: q.locality, addressRegion: q.region, postalCode: q.postalCode, addressCountry: "IN" },
    geo: { "@type": "GeoCoordinates", latitude: q.latitude, longitude: q.longitude },
    hasMap: "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q.mapsQuery || "").replace(/%20/g, "+"),
    areaServed: list(q.areasServed).map((n, i) => i === 0 ? { "@type": "City", name: n } : { "@type": "Place", name: n }),
    openingHoursSpecification: schemaHours(c),
    priceRange: q.priceRange, knowsAbout: list(q.knowsAbout), sameAs: same
  };
}
T.jsonld = (s, c) => {
  const b = s.brand || {};
  const g = { "@context": "https://schema.org", "@graph": [
    { "@type": "WebSite", "@id": SITE + "/#website", url: SITE + "/", name: b.name, inLanguage: "en-IN", publisher: { "@id": SITE + "/#business" } },
    businessLD(s, c)] };
  return `<script type="application/ld+json">\n${JSON.stringify(g, null, 2).replace(/</g, "\\u003c")}\n  </script>`;
};

T.logo = s => {
  const b = s.brand || {};
  return `<a href="#home" class="logo" aria-label="${esc(b.name)} home">
        <!-- Primary: combined CE icon + wordmark PNG -->
        <img
          src="${esc(rel(b.logo))}"
          alt="${esc(b.name)}"
          class="logo-img"
          onerror="this.style.display='none'; document.getElementById('logo-fallback').style.display='flex';"
        >
        <!-- Fallback: CE icon + text when logo.png is missing -->
        <span id="logo-fallback" class="logo-fallback" style="display:none;">
          <img src="${esc(rel(b.logoIcon))}" alt="" class="logo-icon-only"
               onerror="this.style.display='none'">
          <span class="logo-fallback-text">
            <span class="logo-name">${esc(String(b.name || "").toUpperCase())}</span>
            <span class="logo-tagline">${esc(b.tagline)}</span>
          </span>
        </span>
      </a>`;
};

T.hero = s => {
  const h = s.hero || {};
  const style = h.image ? ` style="background-image:url('${esc(h.image).replace(/'/g, "%27")}')"` : "";
  return `<section class="hero" id="home"${style}>
    <div class="hero-overlay">
      <div class="hero-content" data-aos="fade-up">
        <h1>${esc(h.title)}</h1>
        <p>${esc(h.subtitle)}</p>
        <!-- Desktop CTA -->
        <a href="#services" class="btn hero-btn-desktop">${esc(h.button)}</a>
        <!-- Mobile CTAs -->
        <div class="hero-btns-mobile">
          <a href="#properties" class="hero-btn-primary">${esc(h.mobileButton1)}</a>
          <a href="#sell" class="hero-btn-secondary">${esc(h.mobileButton2)}</a>
        </div>
      </div>
    </div>
  </section>`;
};

T.services = s => {
  const v = s.services || {};
  return `<section class="services" id="services">
    <div class="container">
      <h2 class="section-title" data-aos="fade-up">${esc(v.title)}</h2>
      <div class="service-grid">
${list(v.items).map((it, i) => `        <div class="service-card" data-aos="fade-up" data-aos-delay="${Math.min(100 * (i + 1), 1000)}">
          <div class="service-icon">${esc(it.icon)}</div>
          <h3>${esc(it.title)}</h3>
          <div class="service-desc">
            <p>${esc(it.text)}</p>
          </div>
          <div class="service-cue"><span class="service-cue-icon">+</span><span class="service-cue-text">know more</span></div>
        </div>`).join("\n")}
      </div>
    </div>
  </section>`;
};

T.why = s => {
  const v = s.why || {};
  return `<section class="why-choose">
    <div class="container">
      <h2 class="section-title" data-aos="fade-up">${esc(v.title)}</h2>
      <div class="why-carousel-wrapper" data-aos="fade-up">
        <button class="why-carousel-arrow why-carousel-prev" aria-label="Previous">&#8249;</button>
        <div class="why-carousel-track-outer">
          <div class="why-carousel-track">
${list(v.items).map(it => `            <div class="why-card">
              <div class="why-card-icon">${esc(it.icon)}</div>
              <h3>${esc(it.title)}</h3>
              <p>${esc(it.text)}</p>
            </div>`).join("\n")}
          </div>
        </div>
        <button class="why-carousel-arrow why-carousel-next" aria-label="Next">&#8250;</button>
      </div>
      <div class="why-carousel-dots"></div>
    </div>
  </section>`;
};

T.about = s => {
  const a = s.about || {}, bd = a.badge || {};
  if (a.enabled === false) return `<section class="about" id="about" hidden></section>`;
  return `<section class="about" id="about">
    <div class="container">
      <div class="about-card" data-aos="fade-up">

        <div class="about-card-left">
          <img src="${esc(a.photo)}"
               alt="${esc(a.photoAlt)}"
               class="about-avatar">
          <div class="about-card-info">
            <div class="about-card-name">${esc(a.name)}</div>
            <div class="about-card-role">${esc(a.role)}</div>
            <p class="about-card-bio">${esc(a.bio)}</p>
            <div class="about-card-pills">
${list(a.pills).map(p => `              <span class="about-pill">${esc(p)}</span>`).join("\n")}
            </div>
          </div>
        </div>
${bd.enabled === false ? "" : `
        <div class="about-mb-chip">
          <img loading="lazy" decoding="async" src="${esc(bd.logo)}"
               alt="${esc(bd.title)}"
               class="about-mb-chip-logo"
               onerror="this.style.display='none'">
          <div>
            <div class="about-mb-chip-title">${esc(bd.title)}</div>
            <div class="about-mb-chip-sub">${esc(bd.subtitle)}</div>
          </div>
        </div>
`}
      </div>
    </div>
  </section>`;
};

T.stats = s => {
  const v = s.stats || {};
  return `<section class="credibility" id="credibility">
    <div class="container">
      <h2 data-aos="fade-up">${esc(v.title)}</h2>
      <div class="stats">
${list(v.items).map((it, i) => `        <div class="stat" data-aos="fade-up" data-aos-delay="${Math.min(100 * (i + 1), 1000)}">
          <h3 class="counter" data-target="${esc(it.value)}">${esc(it.value)}</h3>
          <p>${esc(it.label)}</p>
        </div>`).join("\n")}
      </div>
    </div>
  </section>`;
};

T.testimonials = s => {
  const v = s.testimonials || {};
  return `<section class="testimonials">
    <div class="container">
      <h2 data-aos="fade-up">${esc(v.title)}</h2>
      <div class="testimonial-slider" data-aos="fade-up" data-aos-delay="200">
${list(v.items).map((it, i) => `        <div class="testimonial${i === 0 ? " active" : ""}">
          <p>"${esc(it.quote)}"</p>
          <h4>- ${esc(it.author)}</h4>
        </div>`).join("\n")}
      </div>
    </div>
  </section>`;
};

const chip = it => `          <div class="partner-chip">
            <div class="partner-chip-logo"><img loading="lazy" decoding="async" src="${esc(it.logo)}" alt="${esc(it.name)}" onerror="this.parentElement.innerHTML='🏦'"></div>
            <div class="partner-chip-name">${esc(it.name)}</div>
            <div class="partner-chip-tag">${esc(it.tag)}</div>
          </div>`;
T.partners = s => {
  const v = s.partners || {};
  if (v.enabled === false) return `<section class="partners-revamp" hidden></section>`;
  const banks = list(v.banks), builders = list(v.builders);
  return `<section class="partners-revamp">
    <div class="partners-header" data-aos="fade-up">
      <div class="partners-eyebrow">${esc(v.eyebrow)}</div>
      <h2>${esc(v.title)}</h2>
      <p>${esc(v.subtitle)}</p>
    </div>

    <div class="partners-tabs" data-aos="fade-up">
      <button class="ptab active" data-ptab="banks">${esc(v.banksTab)}</button>
      <button class="ptab" data-ptab="builders">${esc(v.buildersTab)}</button>
    </div>

    <div class="partners-track-wrap">
      <!-- Banks track -->
      <div class="partners-track active" id="ptab-banks">
        <div class="partners-scroll">
${banks.map(chip).join("\n")}
          <!-- Duplicates for seamless infinite scroll -->
${banks.map(chip).join("\n")}
        </div>
      </div>

      <!-- Builders track -->
      <div class="partners-track" id="ptab-builders">
        <div class="partners-scroll partners-scroll--reverse">
${builders.map(chip).join("\n")}
          <!-- Duplicates for seamless infinite scroll -->
${builders.map(chip).join("\n")}
        </div>
      </div>
    </div>

    <div class="partners-cta" data-aos="fade-up">
      <p>${esc(v.ctaText)}</p>
      <a href="#contact" class="partners-cta-btn">${esc(v.ctaButton)}</a>
    </div>
  </section>`;
};

const social = (c, size) => SOCIAL.filter(([k]) => (c.social || {})[k]).map(([k, label]) => `            <a href="${esc(c.social[k])}" target="_blank" rel="noopener" aria-label="${label}" class="social-icon social-icon--${k}">
              <svg viewBox="0 0 24 24" fill="currentColor" width="${size}" height="${size}">${ICONS[k]}</svg>
            </a>`).join("\n");

T.footer = (s, c) => {
  const b = s.brand || {}, f = s.footer || {}, ad = c.address || {};
  const addr = [ad.line1, ad.line2, ad.line3].filter(Boolean).join(", ");
  const rera = f.reraEnabled === false || !f.reraNumber ? "" : `

      <!-- ── RERA Footer Strip ───────────────────────────────── -->
      <div class="footer-rera-strip">
        <div class="footer-rera-badge">
          <span class="footer-rera-shield">🛡️</span>
          <div class="footer-rera-badge-text">
            <span class="footer-rera-title">${esc(f.reraTitle)}</span>
            <span class="footer-rera-sub">${esc(f.reraSub)}</span>
          </div>
        </div>
        <div class="footer-rera-details">
          <span class="footer-rera-label">${esc(f.reraLabel)}&nbsp;</span>
          <span class="footer-rera-number">${esc(f.reraNumber)}</span>

        </div>

      </div>
`;
  return `<footer class="seo-footer">
    <div class="container">
      <div class="seo-footer-grid">
        <div class="seo-footer-col">
          <h3>${esc(b.name)}</h3>
          <p>${esc(f.about)}</p>
        </div>
        <div class="seo-footer-col">
          <h4>Our Services</h4>
          <ul>
            <li><a href="/properties/">All Properties for Sale in Kolkata</a></li>
${list(f.services).map(x => `            <li>${esc(x)}</li>`).join("\n")}
          </ul>
        </div>
        <div class="seo-footer-col">
          <h4>Areas We Serve</h4>
          <ul>
${list(f.areas).map(x => `            <li>${esc(x)}</li>`).join("\n")}
          </ul>
        </div>
        <div class="seo-footer-col">
          <h4>Contact</h4>
          <ul>
            <li><a href="mailto:${esc(c.email)}">${esc(c.email)}</a></li>
            <li><a href="tel:${esc(c.phoneRaw)}">${esc(c.phone)}</a></li>
            <li><address>${esc(addr)}</address></li>
          </ul>
          <div class="footer-social-icons">
${social(c, 18)}
          </div>
          <p class="seo-footer-copy">&copy; <span id="copyYear">${new Date().getFullYear()}</span> ${esc(b.name)}. ${esc(f.copyright)}</p>
        </div>
      </div>
${rera}
    </div>
  </footer>`;
};

T.whatsapp = (s, c) => {
  const f = s.footer || {};
  const base = (c.social || {}).whatsapp || "https://wa.me/" + String(c.phoneRaw || "").replace(/\D/g, "");
  const href = f.whatsappMessage ? `${base}?text=${encodeURIComponent(f.whatsappMessage)}` : base;
  return `<a class="whatsapp-float"
     href="${esc(href)}"
     target="_blank"
     rel="noopener"
     aria-label="Chat with us on WhatsApp">
    <div class="whatsapp-float__icon">
      <svg viewBox="0 0 24 24" fill="currentColor" width="28" height="28">
        ${ICONS.whatsapp.replace(/(<path[^>]*>)(<path)/, "$1\n        $2")}
      </svg>
    </div>
    <span class="whatsapp-float__label">${esc(f.whatsappLabel)}</span>
  </a>`;
};

// ───────────────────────── apply ─────────────────────────
export function bake(html, site, contact) {
  let out = html;
  for (const [name, fn] of Object.entries(T)) {
    const re = new RegExp(`(<!--@bake:${name}-->)[\\s\\S]*?(<!--@/bake:${name}-->)`);
    if (!re.test(out)) continue;
    const body = fn(site, contact);
    out = out.replace(re, (_, a, z) => `${a}${body}${z}`);
  }
  return out;
}

export function bakeFile() {
  const file = path.join(ROOT, "index.html");
  const read = p => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8")); } catch { return {}; } };
  const site = read("data/site.json"), contact = (read("data/contact.json").contact) || {};
  const html = fs.readFileSync(file, "utf8");
  const out = bake(html, site, contact);
  if (out !== html) fs.writeFileSync(file, out);
  return out !== html;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(bakeFile() ? "index.html updated." : "index.html already up to date.");
}
