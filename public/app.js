const page = document.body.dataset.page || "index";
const appRoot = document.getElementById("app");
const state = {
  bootstrap: null,
  pageData: null,
  socket: null,
  currentGroupId: null,
  call: {
    active: false,
    localStream: null,
    peers: new Map(),
    iceServers: [{ urls: ["stun:stun.l.google.com:19302"] }]
  }
};

document.addEventListener("DOMContentLoaded", init);
window.addEventListener("beforeunload", cleanupCall);

async function init() {
  try {
    state.bootstrap = await api("/api/bootstrap");
    applyTheme(state.bootstrap.settings.theme);
    state.pageData = await loadPageData(page);
    render();
    bindGlobalEvents();
    await initPage();
  } catch (error) {
    console.error(error);
    appRoot.innerHTML = renderFatal(error);
  }
}

function render() {
  const settings = state.bootstrap.settings;
  appRoot.innerHTML = `
    <div class="site-shell">
      ${renderHeader(settings)}
      <main class="page">
        ${renderPage(page, state.pageData)}
      </main>
      ${renderFooter(settings)}
    </div>
    <div class="toast-host" id="toast-host"></div>
    <button class="fab" data-action="new-chat" title="Yangi chat"><i class="ph ph-chat"></i></button>
  `;
}

function renderHeader(settings) {
  const user = state.bootstrap.sessionUser;
  const links = getNavLinks(user);
  const pagePath = page + ".html";
  return `
    <header class="site-header">
      <div class="container">
        <div class="nav-row">
          <a class="brand" href="/index.html">
            <div class="brand-mark">${escapeHtml((settings.brand.name || "C").slice(0, 1))}</div>
            <div class="brand-copy">
              <strong>${escapeHtml(settings.brand.name)}</strong>
              <span>${escapeHtml(settings.brand.tagline)}</span>
            </div>
          </a>
          <nav class="nav-links">
            ${links
              .map(
                (link) =>
                  `<a href="${link.href}" class="${link.href.includes(pagePath) ? "is-active" : ""}">${escapeHtml(
                    link.label
                  )}</a>`
              )
              .join("")}
          </nav>
          <div class="nav-actions">
            ${
              user
                ? `<a class="btn btn-secondary" href="/profile.html">Profil</a><button class="btn btn-primary" data-action="logout">Chiqish</button>`
                : `<a class="btn btn-secondary" href="/login.html">Kirish</a><a class="btn btn-primary" href="/register.html">Ro‘yxatdan o‘tish</a>`
            }
            <button class="hamburger" data-action="toggle-mobile"><i class="ph ph-list"></i></button>
          </div>
        </div>
        <div class="mobile-panel" id="mobile-panel">
          <div class="mobile-nav">
            ${links.map((link) => `<a href="${link.href}">${escapeHtml(link.label)}</a>`).join("")}
            ${
              user
                ? `<a href="/profile.html">Profil</a><button data-action="logout">Chiqish</button>`
                : `<a href="/login.html">Kirish</a><a href="/register.html">Ro‘yxatdan o‘tish</a>`
            }
          </div>
        </div>
      </div>
    </header>
  `;
}

function renderFooter(settings) {
  return `
    <footer class="footer">
      <div class="container footer-grid">
        <div>
          <div class="brand">
            <div class="brand-mark">${escapeHtml((settings.brand.name || "C").slice(0, 1))}</div>
            <div class="brand-copy">
              <strong>${escapeHtml(settings.brand.name)}</strong>
              <span>${escapeHtml(settings.brand.tagline)}</span>
            </div>
          </div>
          <p class="helper">${escapeHtml(settings.about.story)}</p>
        </div>
        <div>
          <h3>Kontakt</h3>
          <p class="helper">${escapeHtml(settings.contact.address)}</p>
          <p class="helper">${escapeHtml(settings.contact.phone)}</p>
          <p class="helper">${escapeHtml(settings.contact.email)}</p>
          <p class="helper">${escapeHtml(settings.contact.telegram)}</p>
        </div>
        <div>
          <h3>Tez havolalar</h3>
          <p><a href="/teachers.html">O‘qituvchilar</a></p>
          <p><a href="/groups.html">Guruhlar</a></p>
          <p><a href="/schedule.html">Jadval</a></p>
          <p><a href="/admin.html">Admin panel</a></p>
        </div>
      </div>
    </footer>
  `;
}

function getNavLinks(user) {
  const base = [
    { href: "/index.html", label: "Bosh sahifa" },
    { href: "/about.html", label: "Markaz haqida" },
    { href: "/teachers.html", label: "O‘qituvchilar" },
    { href: "/groups.html", label: "Guruhlar" },
    { href: "/schedule.html", label: "Jadval" },
    { href: "/search.html", label: "Qidiruv" }
  ];
  if (!user) {
    return base;
  }
  const authLinks = [
    { href: "/dashboard.html", label: "Dashboard" },
    { href: "/chats.html", label: "Chatlar" },
    { href: "/lessons.html", label: "Darslar" }
  ];
  if (user.role === "parent") {
    authLinks.push({ href: "/parent-guard.html", label: "Parent Guard" });
  }
  if (user.role === "admin") {
    authLinks.push({ href: "/admin.html", label: "Admin" });
  }
  return [...base, ...authLinks];
}

async function loadPageData(currentPage) {
  const user = state.bootstrap.sessionUser;
  const id = getParam("id");
  const q = getParam("q");
  switch (currentPage) {
    case "teachers":
      return await api("/api/public/teachers");
    case "teacher":
      if (id) return await api(`/api/public/teachers/${encodeURIComponent(id)}`);
      if (user && user.role === "teacher") return await api("/api/dashboard");
      return null;
    case "register":
      return await api("/api/public/groups");
    case "dashboard":
    case "home":
      return user ? await api("/api/dashboard") : null;
    case "groups":
      return user ? await api("/api/groups") : await api("/api/public/groups");
    case "group":
      if (!id) return null;
      return user ? await api(`/api/groups/${encodeURIComponent(id)}`) : { group: await api(`/api/public/groups/${encodeURIComponent(id)}`), fullAccess: false };
    case "chat":
      return id && user ? await api(`/api/groups/${encodeURIComponent(id)}`) : null;
    case "chats":
      return user ? await api("/api/groups") : [];
    case "schedule":
      return await api("/api/schedule");
    case "lessons":
      return user ? await api("/api/lessons") : null;
    case "lesson":
      return id && user ? await api(`/api/lessons/${encodeURIComponent(id)}`) : null;
    case "profile":
      if (id) return await api(`/api/profile/${encodeURIComponent(id)}`);
      return user ? await api("/api/me") : null;
    case "search":
      return q ? await api(`/api/search?q=${encodeURIComponent(q)}`) : { query: "", teachers: [], groups: [], students: [], lessons: [] };
    case "parent-guard":
    case "student":
      return user ? await api("/api/dashboard") : null;
    case "admin":
      return user && user.role === "admin" ? await api("/api/admin/state") : null;
    default:
      return null;
  }
}

function renderPage(currentPage, data) {
  switch (currentPage) {
    case "index":
      return renderLanding();
    case "about":
      return renderAbout();
    case "teachers":
      return renderTeachers(data || []);
    case "teacher":
      return renderTeacherDetail(data);
    case "login":
      return renderLogin();
    case "register":
      return renderRegister(data || []);
    case "dashboard":
    case "home":
      return renderDashboard(data);
    case "groups":
      return renderGroups(data || []);
    case "group":
      return renderGroup(data);
    case "chats":
      return renderChats(data || []);
    case "chat":
      return renderChat(data);
    case "schedule":
      return renderSchedule(data || []);
    case "lessons":
      return renderLessons(data || []);
    case "lesson":
      return renderLesson(data);
    case "profile":
      return renderProfile(data);
    case "parent-guard":
      return renderParentGuard(data);
    case "student":
      return renderStudent(data);
    case "admin":
      return renderAdmin(data);
    case "search":
      return renderSearch(data || { query: "", teachers: [], groups: [], students: [], lessons: [] });
    default:
      return renderLanding();
  }
}

function renderLanding() {
  const { settings, featuredTeachers, featuredGroups, stats } = state.bootstrap;
  return `
    <section class="hero">
      <div class="hero-video">
        <video autoplay muted loop playsinline poster="${escapeHtml(settings.hero.posterUrl)}">
          <source src="${escapeHtml(settings.hero.videoUrl)}" type="video/mp4" />
        </video>
      </div>
      <div class="hero-overlay"></div>
      <div class="hero-noise"></div>
      <div class="container hero-grid">
        <div class="hero-copy">
          <div class="eyebrow"><i class="ph ph-map-pin"></i> Qarshi shahri uchun premium learning hub</div>
          <h2 class="title">${escapeHtml(settings.hero.title)}</h2>
          <p class="subtitle">${escapeHtml(settings.hero.subtitle)}</p>
          <div class="hero-actions">
            <a class="btn btn-primary" href="/register.html">${escapeHtml(settings.hero.primaryCta)}</a>
            <a class="btn btn-secondary" href="/teachers.html">${escapeHtml(settings.hero.secondaryCta)}</a>
          </div>
          <div class="stat-row">
            ${settings.hero.stats.map((item) => `<div class="stat-card"><strong>${escapeHtml(item.value)}</strong><span>${escapeHtml(item.label)}</span></div>`).join("")}
          </div>
        </div>
        <div class="glass-card">
          <h3>Platforma ichida nimalar bor?</h3>
          <ul>
            <li><span>Guruh chatlari</span><strong>faqat a‘zolar uchun</strong></li>
            <li><span>Video qo‘ng‘iroqlar</span><strong>WebRTC + ExpressTURN</strong></li>
            <li><span>Ota-ona nazorati</span><strong>individual login bilan</strong></li>
            <li><span>Admin branding</span><strong>rang, logo, media boshqaruvi</strong></li>
          </ul>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <div class="section-head">
          <div>
            <div class="eyebrow">Nega Cliffs</div>
            <h3 class="title" style="font-size:clamp(1.8rem,3vw,3rem)">Bitta markaz, to‘liq raqamli boshqaruv</h3>
            <p class="subtitle">${escapeHtml(state.bootstrap.settings.about.story)}</p>
          </div>
        </div>
        <div class="metric-row">
          <div class="metric-card"><strong>${stats.teachers}</strong><span>Aktiv ustoz</span></div>
          <div class="metric-card"><strong>${stats.students}</strong><span>Aktiv o‘quvchi</span></div>
          <div class="metric-card"><strong>${stats.groups}</strong><span>Yo‘lga qo‘yilgan guruh</span></div>
          <div class="metric-card"><strong>${stats.lessons}</strong><span>Yaqin dars va material</span></div>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <div class="section-head">
          <div>
            <div class="eyebrow">Yo‘nalishlar</div>
            <h3 class="title" style="font-size:clamp(1.7rem,3vw,2.8rem)">Premium guruhlar va o‘qituvchilar</h3>
          </div>
        </div>
        <div class="grid grid-3">
          ${featuredGroups.map(renderGroupCard).join("")}
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <div class="section-head">
          <div>
            <div class="eyebrow">Top mentors</div>
            <h3 class="title" style="font-size:clamp(1.7rem,3vw,2.8rem)">Natijaga olib kiradigan ustozlar</h3>
          </div>
          <a class="btn btn-soft" href="/teachers.html">Hammasini ko‘rish</a>
        </div>
        <div class="grid grid-3">
          ${featuredTeachers.map(renderTeacherCard).join("")}
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container panel-layout">
        <div class="card">
          <div class="eyebrow">Parent Guard</div>
          <h3>Ota-onalar uchun kuzatuv paneli</h3>
          <p class="helper">Admin ota-ona uchun login va parol yaratadi. Shundan keyin ular farzandining guruhlari, progressi, davomat foizi va dars jadvalini kuzata oladi.</p>
        </div>
        <div class="card">
          <div class="eyebrow">Admin panel</div>
          <h3>Sayt rangidan tortib hero videoga qadar boshqaruv</h3>
          <p class="helper">Navbar rangi, background, logo, poster, guruhlar, schedule, lessons va parent account shu yerda boshqariladi.</p>
          <div class="toolbar">
            <a class="btn btn-primary" href="/admin.html">Admin panelni ochish</a>
          </div>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <div class="section-head">
          <div>
            <div class="eyebrow">Fikrlar</div>
            <h3 class="title" style="font-size:clamp(1.7rem,3vw,2.8rem)">Ishonch beradigan tajribalar</h3>
          </div>
        </div>
        <div class="grid grid-3">
          ${settings.testimonials.map((item) => `<div class="card"><div class="eyebrow">${escapeHtml(item.role)}</div><p style="font-size:1.05rem; line-height:1.8;">${escapeHtml(item.quote)}</p><strong>${escapeHtml(item.name)}</strong></div>`).join("")}
        </div>
      </div>
    </section>
  `;
}

function renderAbout() {
  const settings = state.bootstrap.settings;
  return `
    <section class="section">
      <div class="container panel-layout">
        <div class="card">
          <div class="eyebrow">Biz haqimizda</div>
          <h2 class="title" style="font-size:clamp(1.8rem,3vw,3rem)">Qarshidagi zamonaviy, nazoratli ta‘lim markazi</h2>
          <p class="subtitle">${escapeHtml(settings.about.story)}</p>
          <p class="helper">${escapeHtml(settings.about.mission)}</p>
        </div>
        <div class="card">
          <div class="eyebrow">Asosiy kuchli tomonlar</div>
          <div class="list">
            ${settings.features.map((feature) => `<div class="list-card">${escapeHtml(feature)}</div>`).join("")}
          </div>
        </div>
      </div>
    </section>
  `;
}

function renderTeachers(items) {
  return `
    <section class="section">
      <div class="container">
        <div class="section-head">
          <div>
            <div class="eyebrow">Mentorlar</div>
            <h2 class="title" style="font-size:clamp(1.9rem,3vw,3.1rem)">Cliffs o‘qituvchilari</h2>
          </div>
        </div>
        <div class="grid grid-3">
          ${items.map(renderTeacherCard).join("") || renderEmpty("Hozircha o‘qituvchilar topilmadi.")}
        </div>
      </div>
    </section>
  `;
}

function renderTeacherDetail(data) {
  if (!data) return renderGuard("O‘qituvchi ma‘lumoti topilmadi.");
  if (data.role) return renderDashboard(data);
  const profile = data.profile;
  return `
    <section class="section">
      <div class="container panel-layout">
        <div class="card">
          <div class="duo">
            <div class="avatar" style="width:92px;height:92px;border-radius:28px"><img src="${escapeHtml(profile.avatarUrl)}" alt="${escapeHtml(profile.fullName)}" /></div>
            <div>
              <div class="eyebrow">${escapeHtml(profile.subject || "Teacher")}</div>
              <h2 style="margin:8px 0 6px">${escapeHtml(profile.fullName)}</h2>
              <p class="helper">${escapeHtml(profile.headline || "")}</p>
            </div>
          </div>
          <p class="subtitle">${escapeHtml(profile.bio || "")}</p>
          <div class="tag-row">
            <span class="tag">${escapeHtml(String(profile.groupCount || 0))} guruh</span>
            <span class="tag">${escapeHtml(String(profile.studentCount || 0))} o‘quvchi</span>
            ${profile.email ? `<span class="tag">${escapeHtml(profile.email)}</span>` : ""}
          </div>
        </div>
        <div class="card">
          <div class="eyebrow">Guruhlar</div>
          <div class="list">
            ${(data.groups || []).map((group) => `<div class="list-card"><h4>${escapeHtml(group.name)}</h4><p class="helper">${escapeHtml(group.description)}</p><a class="btn btn-soft" href="/group.html?id=${encodeURIComponent(group.id)}">Guruh sahifasi</a></div>`).join("") || renderEmpty("Bu o‘qituvchi uchun guruh biriktirilmagan.")}
          </div>
        </div>
      </div>
    </section>
  `;
}

function renderLogin() {
  return `
    <section class="section">
      <div class="container panel-layout">
        <div class="card">
          <div class="eyebrow">Kirish</div>
          <h2 class="title" style="font-size:clamp(1.9rem,3vw,3rem)">Platformaga kirish</h2>
          <p class="subtitle">Admin, ustoz, o‘quvchi va ota-ona rollari uchun bitta tizim.</p>
          <form data-form="login" class="form-grid">
            <div class="field">
              <label>Email</label>
              <input class="input" type="email" name="email" placeholder="name@cliffs.uz" required />
            </div>
            <div class="field">
              <label>Parol</label>
              <input class="input" type="password" name="password" placeholder="••••••••" required />
            </div>
            <div class="toolbar" style="grid-column:1/-1">
              <button class="btn btn-primary" type="submit">Kirish</button>
              <a class="btn btn-soft" href="/register.html">Ro‘yxatdan o‘tish</a>
            </div>
          </form>
        </div>
        <div class="card">
          <div class="eyebrow">Demo access</div>
          <h3>Sinab ko‘rish uchun accountlar</h3>
          <div class="list">
            ${(state.bootstrap.demoAccounts || []).map((account) => `<div class="list-card"><strong>${escapeHtml(account.role)}</strong><p class="helper">${escapeHtml(account.email)}</p><p class="helper">Parol: ${escapeHtml(account.password)}</p></div>`).join("") || `<p class="helper">Production holatida demo accountlar ko‘rsatilmaydi.</p>`}
          </div>
        </div>
      </div>
    </section>
  `;
}

function renderRegister(groups) {
  return `
    <section class="section">
      <div class="container panel-layout">
        <div class="card">
          <div class="eyebrow">Ro‘yxatdan o‘tish</div>
          <h2 class="title" style="font-size:clamp(1.9rem,3vw,3rem)">Kerakli fan, ustoz va guruhni tanlang</h2>
          <p class="subtitle">Ro‘yxatdan o‘tgach, faqat tanlangan guruh chatlari va video darslariga kira olasiz.</p>
          <form data-form="register" class="form-grid">
            <div class="field"><label>To‘liq ism</label><input class="input" name="fullName" required /></div>
            <div class="field"><label>Email</label><input class="input" name="email" type="email" required /></div>
            <div class="field"><label>Telefon</label><input class="input" name="phone" /></div>
            <div class="field"><label>Parol</label><input class="input" name="password" type="password" required /></div>
            <div class="field" style="grid-column:1/-1">
              <label>Guruh</label>
              <select class="select" name="groupId" required>
                <option value="">Guruhni tanlang</option>
                ${groups.map((group) => `<option value="${escapeHtml(group.id)}">${escapeHtml(group.subject)} - ${escapeHtml(group.name)} / ${escapeHtml(group.teacher ? group.teacher.fullName : "Teacher")}</option>`).join("")}
              </select>
            </div>
            <div class="toolbar" style="grid-column:1/-1">
              <button class="btn btn-primary" type="submit">Platformaga qo‘shilish</button>
            </div>
          </form>
        </div>
        <div class="card">
          <div class="eyebrow">Mavjud guruhlar</div>
          <div class="list">
            ${groups.map((group) => `<div class="list-card"><h4>${escapeHtml(group.name)}</h4><p class="helper">${escapeHtml(group.description)}</p><p class="helper">${escapeHtml(group.subject)} · ${escapeHtml(group.level)} · ${escapeHtml(group.teacher ? group.teacher.fullName : "")}</p></div>`).join("")}
          </div>
        </div>
      </div>
    </section>
  `;
}

function renderDashboard(data) {
  if (!state.bootstrap.sessionUser) return renderGuard("Dashboardni ko‘rish uchun login qiling.", "/login.html", "Kirish");
  if (!data) return renderGuard("Dashboard ma‘lumoti topilmadi.");
  return `
    <section class="section">
      <div class="container">
        <div class="section-head">
          <div>
            <div class="eyebrow">${escapeHtml(data.role)}</div>
            <h2 class="title" style="font-size:clamp(1.9rem,3vw,3rem)">${escapeHtml(data.user.fullName)} uchun boshqaruv paneli</h2>
            <p class="subtitle">${escapeHtml(data.user.headline || data.user.bio || "")}</p>
          </div>
        </div>
        <div class="metric-row">
          ${(data.metrics || []).map((item) => `<div class="metric-card"><strong>${escapeHtml(String(item.value))}</strong><span>${escapeHtml(item.label)}</span></div>`).join("")}
        </div>
      </div>
    </section>

    <section class="section section-tight">
      <div class="container panel-layout">
        <div class="card">
          <div class="section-head">
            <div>
              <div class="eyebrow">Mening guruhlarim</div>
              <h3 style="margin:0">Barcha biriktirilgan guruhlar</h3>
            </div>
          </div>
          <div class="grid grid-2">
            ${(data.groups || []).map(renderGroupCard).join("") || renderEmpty("Hozircha guruh biriktirilmagan.")}
          </div>
        </div>
        <div class="card">
          <div class="eyebrow">Yaqin jadval</div>
          <div class="list">
            ${(data.schedules || []).map((item) => `<div class="list-card"><h4>${escapeHtml(item.title)}</h4><p class="helper">${escapeHtml(item.groupName)} · ${escapeHtml(item.day)} · ${escapeHtml(item.startTime)} - ${escapeHtml(item.endTime)}</p></div>`).join("") || renderEmpty("Hozircha jadval mavjud emas.")}
          </div>
        </div>
      </div>
    </section>

    ${data.children ? `
      <section class="section section-tight">
        <div class="container">
          <div class="section-head">
            <div><div class="eyebrow">Farzandlar</div><h3 style="margin:0">Kuzatilayotgan o‘quvchilar</h3></div>
          </div>
          <div class="grid grid-2">
            ${data.children.map((child) => `<div class="card"><div class="duo"><div class="avatar"><img src="${escapeHtml(child.profile.avatarUrl)}" alt="${escapeHtml(child.profile.fullName)}"></div><div><strong>${escapeHtml(child.profile.fullName)}</strong><p class="helper">${escapeHtml(child.profile.headline || "")}</p></div></div><div class="tag-row"><span class="tag">Progress ${escapeHtml(String(child.profile.progressScore))}%</span><span class="tag">Davomat ${escapeHtml(String(child.profile.attendanceRate))}%</span></div><div class="list">${child.groups.map((group) => `<div class="list-card">${escapeHtml(group.name)}</div>`).join("")}</div></div>`).join("")}
          </div>
        </div>
      </section>` : ""}
  `;
}

function renderGroups(items) {
  return `
    <section class="section">
      <div class="container">
        <div class="section-head">
          <div>
            <div class="eyebrow">Guruhlar</div>
            <h2 class="title" style="font-size:clamp(1.9rem,3vw,3rem)">Fan, ustoz va format bo‘yicha guruhlar</h2>
          </div>
        </div>
        <div class="grid grid-3">
          ${items.map(renderGroupCard).join("") || renderEmpty("Guruhlar topilmadi.")}
        </div>
      </div>
    </section>
  `;
}

function renderGroup(data) {
  if (!data) return renderGuard("Guruh ma‘lumoti topilmadi.");
  const group = data.group || data;
  if (!data.fullAccess) {
    return `
      <section class="section">
        <div class="container panel-layout">
          <div class="card">${renderGroupCard(group)}</div>
          <div class="card">
            <div class="eyebrow">A‘zolik talab qilinadi</div>
            <h3>Chat va video dars faqat guruh a‘zolari uchun</h3>
            <p class="helper">Ro‘yxatdan o‘tib shu guruhni tanlaganingizdan so‘ng faqat shu xonada yozisha va video qo‘ng‘iroqqa kira olasiz.</p>
            <div class="toolbar">
              <a class="btn btn-primary" href="/register.html">Ro‘yxatdan o‘tish</a>
              <a class="btn btn-soft" href="/login.html">Kirish</a>
            </div>
          </div>
        </div>
      </section>
    `;
  }
  return `
    <section class="section">
      <div class="container">
        <div class="section-head">
          <div>
            <div class="eyebrow">${escapeHtml(group.subject)}</div>
            <h2 class="title" style="font-size:clamp(1.9rem,3vw,3rem)">${escapeHtml(group.name)}</h2>
            <p class="subtitle">${escapeHtml(group.description)}</p>
          </div>
          <div class="toolbar">
            <a class="btn btn-soft" href="/chat.html?id=${encodeURIComponent(group.id)}">To‘liq chat sahifasi</a>
          </div>
        </div>
        <div class="panel-layout">
          <div class="card">
            <div class="tag-row">
              ${(group.tags || []).map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join("")}
              <span class="tag">${escapeHtml(group.level)}</span>
            </div>
            <div class="chat-layout">
              <div class="card chat-box">
                <div><div class="eyebrow">Guruh chat</div><h3 style="margin:10px 0 0">Faqat shu guruh ichidagi muloqot</h3></div>
                <div class="messages" id="messages"></div>
                <form data-form="chat" class="toolbar">
                  <input class="input" name="text" placeholder="Xabar yozing..." required />
                  <button class="btn btn-primary" type="submit">Yuborish</button>
                </form>
              </div>
              <div>
                <div class="card">
                  <div class="eyebrow">Video dars</div>
                  <p class="helper">${data.callAllowed ? "Mikrofon va kamera ruxsati berilgach, guruhdoshlarga ulanishingiz mumkin." : "Bu rol uchun video dars o‘chirilgan."}</p>
                  ${data.callAllowed ? `<div class="toolbar"><button class="btn btn-primary" type="button" data-action="join-call">Video darsga qo‘shilish</button><button class="btn btn-soft hidden" type="button" data-action="leave-call" id="leave-call-btn">Chiqish</button></div>` : ""}
                </div>
                <div class="video-grid" id="video-grid"><div class="video-tile"><div class="video-label">Mahalliy preview</div></div></div>
                <div class="card" style="margin-top:14px">
                  <div class="eyebrow">Online a‘zolar</div>
                  <div class="list" id="presence-list"></div>
                </div>
              </div>
            </div>
          </div>
          <div class="card">
            <div class="eyebrow">Jadval va a‘zolar</div>
            <div class="list">${(data.schedules || []).map((item) => `<div class="list-card"><strong>${escapeHtml(item.title)}</strong><p class="helper">${escapeHtml(item.day)} · ${escapeHtml(item.startTime)} - ${escapeHtml(item.endTime)} · ${escapeHtml(item.mode)}</p></div>`).join("")}</div>
            <h4 style="margin:18px 0 10px">A‘zolar</h4>
            <div class="list">
              ${(data.members || []).map((member) => `<a class="list-card" href="/profile.html?id=${encodeURIComponent(member.id)}"><div class="duo"><div class="avatar"><img src="${escapeHtml(member.avatarUrl)}" alt="${escapeHtml(member.fullName)}"></div><div><strong>${escapeHtml(member.fullName)}</strong><p class="helper">${escapeHtml(member.role)}</p></div></div></a>`).join("")}
            </div>
          </div>
        </div>
      </div>
    </section>
  `;
}

function renderChats(groups) {
  if (!state.bootstrap.sessionUser) return renderGuard("Chatlar uchun tizimga kiring.", "/login.html", "Kirish");
  return `
    <section class="section">
      <div class="container">
        <div class="section-head"><div><div class="eyebrow">Chatlar</div><h2 class="title" style="font-size:clamp(1.8rem,3vw,3rem)">Mening guruh chatlarim</h2></div></div>
        <div class="grid grid-3">
          ${groups.map((group) => `<div class="card"><div class="duo"><div class="avatar"><img src="${escapeHtml(group.coverUrl)}" alt="${escapeHtml(group.name)}" /></div><div><strong>${escapeHtml(group.name)}</strong><p class="helper">${escapeHtml(group.subject)} · ${escapeHtml(group.teacher ? group.teacher.fullName : "")}</p></div></div><div class="toolbar"><a class="btn btn-primary" href="/chat.html?id=${encodeURIComponent(group.id)}">Chatni ochish</a></div></div>`).join("") || renderEmpty("Hali chatlarga a‘zo emassiz.")}
        </div>
      </div>
    </section>
  `;
}

function renderChat(data) {
  return renderGroup(data);
}

function renderSchedule(items) {
  return `
    <section class="section">
      <div class="container">
        <div class="section-head"><div><div class="eyebrow">Schedule</div><h2 class="title" style="font-size:clamp(1.8rem,3vw,3rem)">Darslar jadvali</h2></div></div>
        <div class="card table-wrap">
          <table class="table">
            <thead><tr><th>Guruh</th><th>Dars</th><th>Kun</th><th>Vaqt</th><th>Format</th><th>Xona</th></tr></thead>
            <tbody>
              ${items.map((item) => `<tr><td>${escapeHtml(item.groupName)}</td><td>${escapeHtml(item.title)}</td><td>${escapeHtml(item.day)}</td><td>${escapeHtml(item.startTime)} - ${escapeHtml(item.endTime)}</td><td>${escapeHtml(item.mode)}</td><td>${escapeHtml(item.classroom)}</td></tr>`).join("") || `<tr><td colspan="6">${renderEmpty("Jadval bo‘sh.")}</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;
}

function renderLessons(items) {
  if (!state.bootstrap.sessionUser) return renderGuard("Dars materiallari uchun tizimga kiring.", "/login.html", "Kirish");
  return `
    <section class="section">
      <div class="container">
        <div class="section-head"><div><div class="eyebrow">Lessons</div><h2 class="title" style="font-size:clamp(1.8rem,3vw,3rem)">Yaqin darslar va materiallar</h2></div></div>
        <div class="grid grid-3">
          ${items.map((item) => `<div class="card"><div class="eyebrow">${escapeHtml(item.groupName)}</div><h3>${escapeHtml(item.title)}</h3><p class="helper">${escapeHtml(item.summary)}</p><div class="tag-row"><span class="tag">${formatDate(item.date)}</span><span class="tag">${escapeHtml(item.status)}</span></div><div class="toolbar"><a class="btn btn-primary" href="/lesson.html?id=${encodeURIComponent(item.id)}">Batafsil</a></div></div>`).join("") || renderEmpty("Darslar topilmadi.")}
        </div>
      </div>
    </section>
  `;
}

function renderLesson(item) {
  if (!item) return renderGuard("Dars topilmadi.");
  return `
    <section class="section">
      <div class="container panel-layout">
        <div class="card">
          <div class="eyebrow">${escapeHtml(item.groupName)}</div>
          <h2>${escapeHtml(item.title)}</h2>
          <p class="subtitle">${escapeHtml(item.summary)}</p>
          <div class="tag-row">
            <span class="tag">${formatDate(item.date)}</span>
            <span class="tag">${escapeHtml(item.status)}</span>
            ${item.teacher ? `<span class="tag">${escapeHtml(item.teacher.fullName)}</span>` : ""}
          </div>
        </div>
        <div class="card">
          <h3>Homework</h3>
          <p class="helper">${escapeHtml(item.homework || "Homework kiritilmagan.")}</p>
          ${item.resourceUrl ? `<a class="btn btn-primary" target="_blank" rel="noreferrer" href="${escapeHtml(item.resourceUrl)}">Materialni ochish</a>` : ""}
        </div>
      </div>
    </section>
  `;
}

function renderProfile(data) {
  const currentUser = state.bootstrap.sessionUser;
  if (!data) return renderGuard("Profil ma‘lumoti topilmadi.");
  const profile = data.profile || data;
  const isSelf = currentUser && currentUser.id === profile.id;
  return `
    <section class="section">
      <div class="container panel-layout">
        <div class="card">
          <div class="duo">
            <div class="avatar" style="width:92px;height:92px;border-radius:28px"><img src="${escapeHtml(profile.avatarUrl || "")}" alt="${escapeHtml(profile.fullName)}" /></div>
            <div>
              <div class="eyebrow">${escapeHtml(profile.role)}</div>
              <h2>${escapeHtml(profile.fullName)}</h2>
              <p class="helper">${escapeHtml(profile.headline || "")}</p>
            </div>
          </div>
          <p class="subtitle">${escapeHtml(profile.bio || "")}</p>
          <div class="tag-row">
            ${profile.subject ? `<span class="tag">${escapeHtml(profile.subject)}</span>` : ""}
            ${profile.phone ? `<span class="tag">${escapeHtml(profile.phone)}</span>` : ""}
            ${profile.email ? `<span class="tag">${escapeHtml(profile.email)}</span>` : ""}
          </div>
        </div>
        <div class="card">
          ${
            isSelf
              ? `
                <div class="eyebrow">Tahrirlash</div>
                <form data-form="profile" class="form-grid">
                  <div class="field"><label>Ism</label><input class="input" name="fullName" value="${escapeAttribute(profile.fullName || "")}" /></div>
                  <div class="field"><label>Telefon</label><input class="input" name="phone" value="${escapeAttribute(profile.phone || "")}" /></div>
                  <div class="field"><label>Avatar URL</label><input class="input" name="avatarUrl" id="profile-avatar-input" value="${escapeAttribute(profile.avatarUrl || "")}" /></div>
                  <div class="field"><label>Shahar</label><input class="input" name="city" value="${escapeAttribute(profile.city || "")}" /></div>
                  <div class="field" style="grid-column:1/-1"><label>Headline</label><input class="input" name="headline" value="${escapeAttribute(profile.headline || "")}" /></div>
                  <div class="field" style="grid-column:1/-1"><label>Bio</label><textarea class="textarea" name="bio">${escapeHtml(profile.bio || "")}</textarea></div>
                  <div class="field"><label>Yangi parol</label><input class="input" type="password" name="password" placeholder="Istasangiz yangilang" /></div>
                  <div class="field"><label>Avatar yuklash</label><input class="input" type="file" data-upload-target="profile-avatar-input" /></div>
                  <div class="toolbar" style="grid-column:1/-1"><button class="btn btn-primary" type="submit">Saqlash</button></div>
                </form>`
              : `
                <div class="eyebrow">Biriktirilgan guruhlar</div>
                <div class="list">
                  ${(data.groups || []).map((group) => `<a class="list-card" href="/group.html?id=${encodeURIComponent(group.id)}"><strong>${escapeHtml(group.name)}</strong><p class="helper">${escapeHtml(group.subject)} · ${escapeHtml(group.level)}</p></a>`).join("") || renderEmpty("Guruh topilmadi.")}
                </div>`
          }
        </div>
      </div>
    </section>
  `;
}

function renderParentGuard(data) {
  if (!state.bootstrap.sessionUser) return renderGuard("Parent guard uchun login qiling.");
  if (!data || state.bootstrap.sessionUser.role !== "parent") return renderGuard("Bu sahifa ota-onalar uchun mo‘ljallangan.");
  return renderDashboard(data);
}

function renderStudent(data) {
  if (state.bootstrap.sessionUser && state.bootstrap.sessionUser.role === "student") return renderDashboard(data);
  return `
    <section class="section">
      <div class="container card">
        <div class="eyebrow">Student life</div>
        <h2 class="title" style="font-size:clamp(1.8rem,3vw,3rem)">Cliffs ichida o‘quvchi tajribasi</h2>
        <p class="subtitle">Ro‘yxatdan o‘tgan o‘quvchi o‘z guruhiga kiradi, shu guruh ichida yozishadi, video darslarda qatnashadi va jadvalni kuzatadi.</p>
        <div class="toolbar"><a class="btn btn-primary" href="/register.html">Guruh tanlash</a><a class="btn btn-soft" href="/login.html">Kirish</a></div>
      </div>
    </section>
  `;
}

function renderAdmin(data) {
  if (!state.bootstrap.sessionUser) return renderGuard("Admin panel uchun login qiling.");
  if (state.bootstrap.sessionUser.role !== "admin" || !data) return renderGuard("Bu sahifa faqat admin uchun.");
  const settings = data.settings;
  return `
    <section class="section">
      <div class="container">
        <div class="section-head"><div><div class="eyebrow">Admin</div><h2 class="title" style="font-size:clamp(1.9rem,3vw,3rem)">Barcha sahifalar va oqimlarni boshqarish</h2></div></div>
      </div>
    </section>
    <section class="section section-tight">
      <div class="container panel-layout">
        <div class="card">
          <div class="eyebrow">Branding</div>
          <form data-form="settings" class="form-grid">
            <div class="field"><label>Brand nomi</label><input class="input" name="brandName" value="${escapeAttribute(settings.brand.name || "")}" /></div>
            <div class="field"><label>Tagline</label><input class="input" name="tagline" value="${escapeAttribute(settings.brand.tagline || "")}" /></div>
            <div class="field" style="grid-column:1/-1"><label>Hero title</label><input class="input" name="heroTitle" value="${escapeAttribute(settings.hero.title || "")}" /></div>
            <div class="field" style="grid-column:1/-1"><label>Hero subtitle</label><textarea class="textarea" name="heroSubtitle">${escapeHtml(settings.hero.subtitle || "")}</textarea></div>
            <div class="field"><label>Phone</label><input class="input" name="contactPhone" value="${escapeAttribute(settings.contact.phone || "")}" /></div>
            <div class="field"><label>Telegram</label><input class="input" name="contactTelegram" value="${escapeAttribute(settings.contact.telegram || "")}" /></div>
            <div class="field" style="grid-column:1/-1"><label>Address</label><input class="input" name="contactAddress" value="${escapeAttribute(settings.contact.address || "")}" /></div>
            <div class="field"><label>Hero video URL</label><input class="input" id="admin-hero-video" name="heroVideoUrl" value="${escapeAttribute(settings.hero.videoUrl || "")}" /></div>
            <div class="field"><label>Poster URL</label><input class="input" id="admin-hero-poster" name="heroPosterUrl" value="${escapeAttribute(settings.hero.posterUrl || "")}" /></div>
            <div class="field"><label>Hero video upload</label><input class="input" type="file" data-upload-target="admin-hero-video" /></div>
            <div class="field"><label>Poster upload</label><input class="input" type="file" data-upload-target="admin-hero-poster" /></div>
            <div class="field"><label>Primary color</label><input class="input" name="primary" type="color" value="${escapeAttribute(settings.theme.primary || "#16c4b7")}" /></div>
            <div class="field"><label>Accent color</label><input class="input" name="accent" type="color" value="${escapeAttribute(settings.theme.accent || "#ff8c42")}" /></div>
            <div class="field"><label>Navbar color</label><input class="input" name="navbar" type="color" value="${escapeAttribute(settings.theme.navbar || "#06101d")}" /></div>
            <div class="field"><label>Background color</label><input class="input" name="background" type="color" value="${escapeAttribute(settings.theme.background || "#f6f8fb")}" /></div>
            <div class="field"><label>Text color</label><input class="input" name="text" type="color" value="${escapeAttribute(settings.theme.text || "#0f172a")}" /></div>
            <div class="toolbar" style="grid-column:1/-1"><button class="btn btn-primary" type="submit">Brandingni saqlash</button></div>
          </form>
        </div>
        <div class="card"><div class="eyebrow">Demo credentials</div><div class="list">${(data.demoAccounts || []).map((item) => `<div class="list-card"><strong>${escapeHtml(item.role)}</strong><p class="helper">${escapeHtml(item.email)} / ${escapeHtml(item.password)}</p></div>`).join("")}</div></div>
      </div>
    </section>
    <section class="section section-tight">
      <div class="container panel-layout">
        <div class="card">
          <div class="eyebrow">Foydalanuvchi qo‘shish</div>
          <form data-form="user" class="form-grid">
            <input type="hidden" name="id" />
            <div class="field"><label>Role</label><select class="select" name="role"><option value="teacher">Teacher</option><option value="student">Student</option><option value="parent">Parent</option><option value="admin">Admin</option></select></div>
            <div class="field"><label>Ism</label><input class="input" name="fullName" required /></div>
            <div class="field"><label>Email</label><input class="input" name="email" type="email" required /></div>
            <div class="field"><label>Parol</label><input class="input" name="password" placeholder="Yangi yoki yangilanadigan parol" /></div>
            <div class="field"><label>Telefon</label><input class="input" name="phone" /></div>
            <div class="field"><label>Fan</label><input class="input" name="subject" /></div>
            <div class="field"><label>Shahar</label><input class="input" name="city" value="Qarshi" /></div>
            <div class="field"><label>Avatar URL</label><input class="input" id="admin-user-avatar" name="avatarUrl" /></div>
            <div class="field"><label>Avatar upload</label><input class="input" type="file" data-upload-target="admin-user-avatar" /></div>
            <div class="field" style="grid-column:1/-1"><label>Headline</label><input class="input" name="headline" /></div>
            <div class="field" style="grid-column:1/-1"><label>Bio</label><textarea class="textarea" name="bio"></textarea></div>
            <div class="field"><label>Student group IDs</label><input class="input" name="groupIds" placeholder="grp_ielts,grp_math" /></div>
            <div class="field"><label>Parent linked student IDs</label><input class="input" name="linkedStudentIds" placeholder="usr_student_aziz" /></div>
            <div class="toolbar" style="grid-column:1/-1"><button class="btn btn-primary" type="submit">Foydalanuvchini saqlash</button></div>
          </form>
        </div>
        <div class="card">
          <div class="eyebrow">Foydalanuvchilar</div>
          <div class="list">
            ${data.users.map((user) => `<div class="list-card"><div class="duo"><div class="avatar"><img src="${escapeHtml(user.avatarUrl || "")}" alt="${escapeHtml(user.fullName)}"></div><div><strong>${escapeHtml(user.fullName)}</strong><p class="helper">${escapeHtml(user.role)} · ${escapeHtml(user.subject || "")}</p></div></div><div class="toolbar"><button class="btn btn-soft" type="button" data-action="edit-user" data-payload="${escapeAttribute(JSON.stringify(user))}">Edit</button><button class="btn btn-secondary" type="button" data-action="delete-user" data-id="${escapeAttribute(user.id)}">Delete</button></div></div>`).join("")}
          </div>
        </div>
      </div>
    </section>
    <section class="section section-tight">
      <div class="container panel-layout">
        <div class="card">
          <div class="eyebrow">Guruh qo‘shish</div>
          <form data-form="group" class="form-grid">
            <input type="hidden" name="id" />
            <div class="field"><label>Nomi</label><input class="input" name="name" required /></div>
            <div class="field"><label>Kod</label><input class="input" name="code" /></div>
            <div class="field"><label>Fan</label><input class="input" name="subject" required /></div>
            <div class="field"><label>Level</label><input class="input" name="level" /></div>
            <div class="field"><label>Teacher ID</label><input class="input" name="teacherId" /></div>
            <div class="field"><label>Capacity</label><input class="input" name="capacity" type="number" /></div>
            <div class="field"><label>Mode</label><input class="input" name="mode" /></div>
            <div class="field"><label>Room name</label><input class="input" name="roomName" /></div>
            <div class="field"><label>Cover URL</label><input class="input" id="admin-group-cover" name="coverUrl" /></div>
            <div class="field"><label>Cover upload</label><input class="input" type="file" data-upload-target="admin-group-cover" /></div>
            <div class="field"><label>Taglar</label><input class="input" name="tags" placeholder="IELTS,Online" /></div>
            <div class="field" style="grid-column:1/-1"><label>Student IDs</label><input class="input" name="studentIds" placeholder="usr_student_aziz,usr_student_mahliyo" /></div>
            <div class="field" style="grid-column:1/-1"><label>Tavsif</label><textarea class="textarea" name="description"></textarea></div>
            <div class="toolbar" style="grid-column:1/-1"><button class="btn btn-primary" type="submit">Guruhni saqlash</button></div>
          </form>
        </div>
        <div class="card">
          <div class="eyebrow">Guruhlar</div>
          <div class="list">
            ${data.groups.map((group) => `<div class="list-card"><strong>${escapeHtml(group.name)}</strong><p class="helper">${escapeHtml(group.subject)} · ${escapeHtml(group.teacher ? group.teacher.fullName : "No teacher")}</p><div class="toolbar"><button class="btn btn-soft" type="button" data-action="edit-group" data-payload="${escapeAttribute(JSON.stringify(group))}">Edit</button><button class="btn btn-secondary" type="button" data-action="delete-group" data-id="${escapeAttribute(group.id)}">Delete</button></div></div>`).join("")}
          </div>
        </div>
      </div>
    </section>
    <section class="section section-tight">
      <div class="container panel-layout">
        <div class="card">
          <div class="eyebrow">Jadval qo‘shish</div>
          <form data-form="schedule" class="form-grid">
            <input type="hidden" name="id" />
            <div class="field"><label>Group ID</label><input class="input" name="groupId" required /></div>
            <div class="field"><label>Kun</label><input class="input" name="day" required /></div>
            <div class="field"><label>Boshlanish</label><input class="input" name="startTime" type="time" required /></div>
            <div class="field"><label>Tugash</label><input class="input" name="endTime" type="time" required /></div>
            <div class="field"><label>Mode</label><input class="input" name="mode" /></div>
            <div class="field"><label>Xona</label><input class="input" name="classroom" /></div>
            <div class="field" style="grid-column:1/-1"><label>Sarlavha</label><input class="input" name="title" required /></div>
            <div class="toolbar" style="grid-column:1/-1"><button class="btn btn-primary" type="submit">Jadvalni saqlash</button></div>
          </form>
        </div>
        <div class="card">
          <div class="eyebrow">Mavjud jadval</div>
          <div class="list">
            ${data.schedules.map((item) => `<div class="list-card"><strong>${escapeHtml(item.groupName)} · ${escapeHtml(item.title)}</strong><p class="helper">${escapeHtml(item.day)} · ${escapeHtml(item.startTime)} - ${escapeHtml(item.endTime)}</p><div class="toolbar"><button class="btn btn-soft" type="button" data-action="edit-schedule" data-payload="${escapeAttribute(JSON.stringify(item))}">Edit</button><button class="btn btn-secondary" type="button" data-action="delete-schedule" data-id="${escapeAttribute(item.id)}">Delete</button></div></div>`).join("")}
          </div>
        </div>
      </div>
    </section>
    <section class="section section-tight">
      <div class="container panel-layout">
        <div class="card">
          <div class="eyebrow">Dars qo‘shish</div>
          <form data-form="lesson" class="form-grid">
            <input type="hidden" name="id" />
            <div class="field"><label>Group ID</label><input class="input" name="groupId" required /></div>
            <div class="field"><label>Teacher ID</label><input class="input" name="teacherId" /></div>
            <div class="field" style="grid-column:1/-1"><label>Title</label><input class="input" name="title" required /></div>
            <div class="field"><label>Date</label><input class="input" name="date" type="datetime-local" required /></div>
            <div class="field"><label>Status</label><input class="input" name="status" /></div>
            <div class="field" style="grid-column:1/-1"><label>Resource URL</label><input class="input" name="resourceUrl" /></div>
            <div class="field" style="grid-column:1/-1"><label>Summary</label><textarea class="textarea" name="summary"></textarea></div>
            <div class="field" style="grid-column:1/-1"><label>Homework</label><textarea class="textarea" name="homework"></textarea></div>
            <div class="toolbar" style="grid-column:1/-1"><button class="btn btn-primary" type="submit">Darsni saqlash</button></div>
          </form>
        </div>
        <div class="card">
          <div class="eyebrow">Darslar</div>
          <div class="list">
            ${data.lessons.map((item) => `<div class="list-card"><strong>${escapeHtml(item.title)}</strong><p class="helper">${escapeHtml(item.groupName)} · ${formatDate(item.date)}</p><div class="toolbar"><button class="btn btn-soft" type="button" data-action="edit-lesson" data-payload="${escapeAttribute(JSON.stringify(item))}">Edit</button><button class="btn btn-secondary" type="button" data-action="delete-lesson" data-id="${escapeAttribute(item.id)}">Delete</button></div></div>`).join("")}
          </div>
        </div>
      </div>
    </section>
  `;
}

function renderSearch(data) {
  return `
    <section class="section">
      <div class="container">
        <div class="section-head"><div><div class="eyebrow">Qidiruv</div><h2 class="title" style="font-size:clamp(1.8rem,3vw,3rem)">Teacher, student, group va lesson qidiruvi</h2></div></div>
        <div class="card">
          <form data-form="search" class="toolbar">
            <input class="input" name="q" value="${escapeAttribute(data.query || "")}" placeholder="Masalan: IELTS, Sarvinoz, Math..." />
            <button class="btn btn-primary" type="submit">Qidirish</button>
          </form>
        </div>
        <div class="grid grid-2" style="margin-top:18px">
          <div class="card"><div class="eyebrow">Teachers</div><div class="list">${(data.teachers || []).map(renderSearchTeacher).join("") || renderEmpty("Natija yo‘q.")}</div></div>
          <div class="card"><div class="eyebrow">Groups</div><div class="list">${(data.groups || []).map((group) => `<a class="list-card" href="/group.html?id=${encodeURIComponent(group.id)}"><strong>${escapeHtml(group.name)}</strong><p class="helper">${escapeHtml(group.subject)} · ${escapeHtml(group.level)}</p></a>`).join("") || renderEmpty("Natija yo‘q.")}</div></div>
          ${state.bootstrap.sessionUser ? `<div class="card"><div class="eyebrow">Students</div><div class="list">${(data.students || []).map((student) => `<a class="list-card" href="/profile.html?id=${encodeURIComponent(student.id)}"><strong>${escapeHtml(student.fullName)}</strong><p class="helper">${escapeHtml(student.subject || "")}</p></a>`).join("") || renderEmpty("Natija yo‘q.")}</div></div><div class="card"><div class="eyebrow">Lessons</div><div class="list">${(data.lessons || []).map((lesson) => `<a class="list-card" href="/lesson.html?id=${encodeURIComponent(lesson.id)}"><strong>${escapeHtml(lesson.title)}</strong><p class="helper">${escapeHtml(lesson.groupName)}</p></a>`).join("") || renderEmpty("Natija yo‘q.")}</div></div>` : ""}
        </div>
      </div>
    </section>
  `;
}

function renderGroupCard(group) {
  return `<article class="card group-card"><div class="cover"><img src="${escapeHtml(group.coverUrl || "")}" alt="${escapeHtml(group.name)}" /></div><div class="eyebrow">${escapeHtml(group.subject)}</div><h3>${escapeHtml(group.name)}</h3><p class="helper">${escapeHtml(group.description)}</p><div class="tag-row"><span class="tag">${escapeHtml(group.level || "")}</span><span class="tag">${escapeHtml(group.mode || "")}</span></div><div class="toolbar"><a class="btn btn-primary" href="/group.html?id=${encodeURIComponent(group.id)}">Ochish</a>${group.teacher ? `<a class="btn btn-soft" href="/teacher.html?id=${encodeURIComponent(group.teacher.id)}">Ustoz</a>` : ""}</div></article>`;
}

function renderTeacherCard(teacher) {
  return `<article class="card teacher-card"><div class="cover"><img src="${escapeHtml(teacher.avatarUrl || "")}" alt="${escapeHtml(teacher.fullName)}" /></div><div class="eyebrow">${escapeHtml(teacher.subject || "Teacher")}</div><h3>${escapeHtml(teacher.fullName)}</h3><p class="helper">${escapeHtml(teacher.headline || "")}</p><div class="tag-row"><span class="tag">${escapeHtml(String(teacher.groupCount || 0))} guruh</span><span class="tag">${escapeHtml(String(teacher.studentCount || 0))} o‘quvchi</span></div><div class="toolbar"><a class="btn btn-primary" href="/teacher.html?id=${encodeURIComponent(teacher.id)}">Profil</a></div></article>`;
}

function renderSearchTeacher(teacher) {
  return `<a class="list-card" href="/teacher.html?id=${encodeURIComponent(teacher.id)}"><strong>${escapeHtml(teacher.fullName)}</strong><p class="helper">${escapeHtml(teacher.subject || "")}</p></a>`;
}

function renderGuard(message, href = "/index.html", label = "Bosh sahifa") {
  return `<section class="section"><div class="container"><div class="empty-state center"><h3>${escapeHtml(message)}</h3><p class="helper">Agar kerak bo‘lsa login qilib yoki ro‘yxatdan o‘tib davom etishingiz mumkin.</p><div class="toolbar" style="justify-content:center"><a class="btn btn-primary" href="${href}">${escapeHtml(label)}</a></div></div></div></section>`;
}

function renderEmpty(message) {
  return `<div class="empty-state">${escapeHtml(message)}</div>`;
}

function renderFatal(error) {
  return `<section class="section"><div class="container"><div class="empty-state"><h3>Xatolik yuz berdi</h3><p class="helper">${escapeHtml(error.message || "Noma‘lum xatolik")}</p></div></div></section>`;
}

async function initPage() {
  bindUploadInputs();
  if (page === "group" || page === "chat") {
    await initRealtimeGroup();
  }
}

function bindGlobalEvents() {
  document.addEventListener("click", handleClick);
  document.addEventListener("submit", handleSubmit);
}

async function handleClick(event) {
  const actionElement = event.target.closest("[data-action]");
  if (!actionElement) return;
  const action = actionElement.dataset.action;
  if (action === "toggle-mobile") {
    const panel = document.getElementById("mobile-panel");
    if (panel) panel.classList.toggle("is-open");
    return;
  }
  if (action === "logout") {
    event.preventDefault();
    await api("/api/auth/logout", { method: "POST" });
    localStorage.removeItem("cliffsToken");
    window.location.href = "/index.html";
    return;
  }
  if (action === "new-chat") {
    openComposeModal();
    return;
  }
  if (action === "close-compose") {
    closeComposeModal();
    return;
  }
  if (action === "join-call") {
    await joinCall();
    return;
  }
  if (action === "leave-call") {
    cleanupCall();
    return;
  }
  if (action.startsWith("edit-")) {
    populateAdminForm(action, actionElement.dataset.payload);
    return;
  }
  if (action.startsWith("delete-")) {
    await handleDelete(action, actionElement.dataset.id);
  }
}

async function handleSubmit(event) {
  const form = event.target;
  const formType = form.dataset.form;
  if (!formType) return;
  event.preventDefault();
  try {
    if (formType === "login") {
      const response = await api("/api/auth/login", { method: "POST", body: JSON.stringify(formToObject(form)) });
      localStorage.setItem("cliffsToken", response.token);
      showToast("Tizimga muvaffaqiyatli kirdingiz.");
      window.location.href = "/dashboard.html";
      return;
    }
    if (formType === "register") {
      const response = await api("/api/auth/register", { method: "POST", body: JSON.stringify(formToObject(form)) });
      localStorage.setItem("cliffsToken", response.token);
      showToast("Ro‘yxatdan o‘tish muvaffaqiyatli yakunlandi.");
      window.location.href = "/dashboard.html";
      return;
    }
    if (formType === "profile") {
      await api("/api/profile", { method: "PUT", body: JSON.stringify(formToObject(form)) });
      showToast("Profil saqlandi.");
      setTimeout(() => window.location.reload(), 400);
      return;
    }
    if (formType === "chat") {
      const input = form.querySelector('input[name="text"]');
      if (!input || !state.socket || !state.currentGroupId) return;
      const text = input.value.trim();
      if (!text) return;
      state.socket.emit("message:send", { groupId: state.currentGroupId, text }, (response) => {
        if (!response || !response.ok) {
          showToast(response && response.message ? response.message : "Xabar yuborilmadi.");
          return;
        }
        input.value = "";
      });
      return;
    }
    if (formType === "search") {
      const body = formToObject(form);
      window.location.href = `/search.html?q=${encodeURIComponent(body.q || "")}`;
      return;
    }
    if (formType === "settings") {
      const body = formToObject(form);
      await api("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify({
          brand: { name: body.brandName, tagline: body.tagline },
          hero: { title: body.heroTitle, subtitle: body.heroSubtitle, videoUrl: body.heroVideoUrl, posterUrl: body.heroPosterUrl },
          contact: { phone: body.contactPhone, telegram: body.contactTelegram, address: body.contactAddress },
          theme: { primary: body.primary, accent: body.accent, navbar: body.navbar, background: body.background, text: body.text }
        })
      });
      showToast("Branding yangilandi.");
      setTimeout(() => window.location.reload(), 400);
      return;
    }
    if (formType === "user") {
      const body = formToObject(form);
      const method = body.id ? "PUT" : "POST";
      const url = body.id ? `/api/admin/users/${encodeURIComponent(body.id)}` : "/api/admin/users";
      await api(url, { method, body: JSON.stringify(body) });
      showToast("Foydalanuvchi saqlandi.");
      setTimeout(() => window.location.reload(), 400);
      return;
    }
    if (formType === "group") {
      const body = formToObject(form);
      const method = body.id ? "PUT" : "POST";
      const url = body.id ? `/api/admin/groups/${encodeURIComponent(body.id)}` : "/api/admin/groups";
      await api(url, { method, body: JSON.stringify(body) });
      showToast("Guruh saqlandi.");
      setTimeout(() => window.location.reload(), 400);
      return;
    }
    if (formType === "schedule") {
      const body = formToObject(form);
      const method = body.id ? "PUT" : "POST";
      const url = body.id ? `/api/admin/schedules/${encodeURIComponent(body.id)}` : "/api/admin/schedules";
      await api(url, { method, body: JSON.stringify(body) });
      showToast("Jadval saqlandi.");
      setTimeout(() => window.location.reload(), 400);
      return;
    }
    if (formType === "lesson") {
      const body = formToObject(form);
      if (body.date) body.date = new Date(body.date).toISOString();
      const method = body.id ? "PUT" : "POST";
      const url = body.id ? `/api/admin/lessons/${encodeURIComponent(body.id)}` : "/api/admin/lessons";
      await api(url, { method, body: JSON.stringify(body) });
      showToast("Dars saqlandi.");
      setTimeout(() => window.location.reload(), 400);
      return;
    }
  } catch (error) {
    showToast(error.message || "Xatolik yuz berdi.");
  }
}

function populateAdminForm(action, payload) {
  if (!payload) return;
  const data = JSON.parse(payload);
  if (action === "edit-user") {
    const form = document.querySelector('[data-form="user"]');
    if (!form) return;
    form.elements.id.value = data.id || "";
    form.elements.role.value = data.role || "student";
    form.elements.fullName.value = data.fullName || "";
    form.elements.email.value = data.email || "";
    form.elements.phone.value = data.phone || "";
    form.elements.subject.value = data.subject || "";
    form.elements.city.value = data.city || "";
    form.elements.avatarUrl.value = data.avatarUrl || "";
    form.elements.headline.value = data.headline || "";
    form.elements.bio.value = data.bio || "";
    form.elements.groupIds.value = (data.groupIds || []).join(",");
    form.elements.linkedStudentIds.value = (data.linkedStudentIds || []).join(",");
    form.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  if (action === "edit-group") {
    const form = document.querySelector('[data-form="group"]');
    if (!form) return;
    form.elements.id.value = data.id || "";
    form.elements.name.value = data.name || "";
    form.elements.code.value = data.code || "";
    form.elements.subject.value = data.subject || "";
    form.elements.level.value = data.level || "";
    form.elements.teacherId.value = data.teacher ? data.teacher.id : "";
    form.elements.capacity.value = data.capacity || "";
    form.elements.mode.value = data.mode || "";
    form.elements.roomName.value = data.roomName || "";
    form.elements.coverUrl.value = data.coverUrl || "";
    form.elements.tags.value = (data.tags || []).join(",");
    form.elements.description.value = data.description || "";
    form.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  if (action === "edit-schedule") {
    const form = document.querySelector('[data-form="schedule"]');
    if (!form) return;
    form.elements.id.value = data.id || "";
    form.elements.groupId.value = data.groupId || "";
    form.elements.day.value = data.day || "";
    form.elements.startTime.value = data.startTime || "";
    form.elements.endTime.value = data.endTime || "";
    form.elements.mode.value = data.mode || "";
    form.elements.classroom.value = data.classroom || "";
    form.elements.title.value = data.title || "";
    form.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  if (action === "edit-lesson") {
    const form = document.querySelector('[data-form="lesson"]');
    if (!form) return;
    form.elements.id.value = data.id || "";
    form.elements.groupId.value = data.groupId || "";
    form.elements.teacherId.value = data.teacher ? data.teacher.id : "";
    form.elements.title.value = data.title || "";
    form.elements.date.value = toDateTimeLocal(data.date);
    form.elements.status.value = data.status || "";
    form.elements.resourceUrl.value = data.resourceUrl || "";
    form.elements.summary.value = data.summary || "";
    form.elements.homework.value = data.homework || "";
    form.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

async function handleDelete(action, id) {
  if (!id) return;
  if (!window.confirm("Ushbu elementni o‘chirishni tasdiqlaysizmi?")) return;
  try {
    if (action === "delete-user") await api(`/api/admin/users/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (action === "delete-group") await api(`/api/admin/groups/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (action === "delete-schedule") await api(`/api/admin/schedules/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (action === "delete-lesson") await api(`/api/admin/lessons/${encodeURIComponent(id)}`, { method: "DELETE" });
    showToast("Element o‘chirildi.");
    setTimeout(() => window.location.reload(), 300);
  } catch (error) {
    showToast(error.message || "O‘chirishda xatolik.");
  }
}

async function initRealtimeGroup() {
  const data = state.pageData;
  if (!data || !data.fullAccess || !state.bootstrap.sessionUser) return;
  state.currentGroupId = data.group.id;
  await ensureSocket();
  state.socket.emit("group:subscribe", { groupId: state.currentGroupId }, (response) => {
    if (!response || !response.ok) {
      showToast(response && response.message ? response.message : "Chatga ulanib bo‘lmadi.");
      return;
    }
    renderMessages(response.messages || []);
    renderPresenceList(response.onlineUsers || []);
    renderCallUsers(response.callParticipants || []);
  });
}

async function ensureSocket() {
  if (state.socket) return state.socket;
  const token = localStorage.getItem("cliffsToken");
  if (!token || !window.io) return null;
  state.socket = window.io({ auth: { token } });
  state.socket.on("message:new", (payload) => {
    if (payload.groupId !== state.currentGroupId) return;
    appendMessage(payload.message);
  });
  state.socket.on("group:presence", (payload) => {
    if (payload.groupId !== state.currentGroupId) return;
    renderPresenceList(payload.users || []);
  });
  state.socket.on("call:participants", (payload) => {
    if (payload.groupId !== state.currentGroupId) return;
    renderCallUsers(payload.users || []);
    syncPeerGrid(payload.users || []);
  });
  state.socket.on("webrtc:signal", async (payload) => {
    if (payload.groupId !== state.currentGroupId) return;
    await handleSignal(payload.fromUserId, payload.signal);
  });
  state.socket.on("connect_error", () => showToast("Realtime xizmatga ulanib bo‘lmadi."));
  return state.socket;
}

function renderMessages(messages) {
  const container = document.getElementById("messages");
  if (!container) return;
  container.innerHTML = "";
  messages.forEach((message) => appendMessage(message));
  container.scrollTop = container.scrollHeight;
}

function appendMessage(message) {
  const container = document.getElementById("messages");
  if (!container) return;
  const me = state.bootstrap.sessionUser;
  const author = message.author || {};
  const isMe = message.author && me && message.author.id === me.id;
  const item = document.createElement("div");
  item.className = "message" + (isMe ? " is-me" : "");
  item.innerHTML = `
    <div class="message-inner">
      ${!isMe ? `<div class="msg-avatar"><img src="${escapeHtml(author.avatarUrl || '/images/default-avatar.png')}" alt="${escapeHtml(
        author.fullName || ''
      )}" /></div>` : ''}
      <div class="msg-bubble">
        ${!isMe ? `<div class="msg-name">${escapeHtml(author.fullName || 'Unknown')}</div>` : ''}
        <div class="msg-text">${escapeHtml(message.text)}</div>
        <small class="msg-time">${formatDateTime(message.createdAt)}</small>
      </div>
    </div>
  `;
  container.appendChild(item);
  container.scrollTop = container.scrollHeight;
}

function renderPresenceList(users) {
  const container = document.getElementById("presence-list");
  if (!container) return;
  container.innerHTML = users.length
    ? users.map((user) => `<a class="list-card" href="/profile.html?id=${encodeURIComponent(user.id)}"><div class="duo"><div class="avatar"><img src="${escapeHtml(user.avatarUrl || "")}" alt="${escapeHtml(user.fullName)}" /></div><div><strong>${escapeHtml(user.fullName)}</strong><p class="helper">${escapeHtml(user.role)}</p></div></div></a>`).join("")
    : renderEmpty("Hozircha online a‘zo yo‘q.");
}

function renderCallUsers(users) {
  const leaveBtn = document.getElementById("leave-call-btn");
  if (leaveBtn) leaveBtn.classList.toggle("hidden", !state.call.active);
  const presence = document.getElementById("presence-list");
  if (presence) {
    const first = presence.querySelector(".notice");
    if (first) first.remove();
    if (state.call.active && users.length) {
      const note = document.createElement("div");
      note.className = "notice";
      note.textContent = "Video darsga ulanganlar: " + users.map((user) => user.fullName).join(", ");
      presence.prepend(note);
    }
  }
}

async function joinCall() {
  try {
    if (!state.currentGroupId) return;
    await ensureSocket();
    await ensureLocalMedia();
    state.socket.emit("call:join", { groupId: state.currentGroupId }, (response) => {
      if (!response || !response.ok) {
        showToast(response && response.message ? response.message : "Video darsga ulanishda xatolik.");
        return;
      }
      state.call.active = true;
      state.call.iceServers = response.iceServers || state.call.iceServers;
      renderCallUsers(response.participants || []);
      syncPeerGrid(response.participants || []);
      showToast("Video darsga qo‘shildingiz.");
    });
  } catch (error) {
    showToast(error.message || "Kamera yoki mikrofonni yoqib bo‘lmadi.");
  }
}

async function ensureLocalMedia() {
  if (state.call.localStream) return state.call.localStream;
  const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
  state.call.localStream = stream;
  mountLocalVideo(stream);
  return stream;
}

function mountLocalVideo(stream) {
  const grid = document.getElementById("video-grid");
  if (!grid) return;
  let tile = grid.querySelector('[data-video="local"]');
  if (!tile) {
    tile = document.createElement("div");
    tile.className = "video-tile";
    tile.dataset.video = "local";
    tile.innerHTML = `<div class="video-label">Siz</div>`;
    grid.prepend(tile);
  }
  let video = tile.querySelector("video");
  if (!video) {
    video = document.createElement("video");
    video.autoplay = true;
    video.muted = true;
    video.playsInline = true;
    tile.prepend(video);
  }
  video.srcObject = stream;
}

function syncPeerGrid(users) {
  if (!state.call.active || !state.call.localStream) return;
  const me = state.bootstrap.sessionUser;
  const remoteUsers = users.filter((user) => user.id !== me.id);
  remoteUsers.forEach((user) => {
    ensurePeer(user.id);
    if (me.id < user.id) {
      createOffer(user.id).catch((error) => console.error(error));
    }
  });
  for (const [userId, connection] of state.call.peers.entries()) {
    if (!remoteUsers.some((user) => user.id === userId)) {
      connection.close();
      state.call.peers.delete(userId);
      removeRemoteTile(userId);
    }
  }
}

function ensurePeer(remoteUserId) {
  if (state.call.peers.has(remoteUserId)) return state.call.peers.get(remoteUserId);
  const peer = new RTCPeerConnection({ iceServers: state.call.iceServers });
  state.call.localStream.getTracks().forEach((track) => peer.addTrack(track, state.call.localStream));
  peer.onicecandidate = (event) => {
    if (!event.candidate) return;
    state.socket.emit("webrtc:signal", { groupId: state.currentGroupId, targetUserId: remoteUserId, signal: { type: "ice-candidate", candidate: event.candidate } });
  };
  peer.ontrack = (event) => {
    mountRemoteVideo(remoteUserId, event.streams[0]);
  };
  peer.onconnectionstatechange = () => {
    if (["failed", "disconnected", "closed"].includes(peer.connectionState)) {
      removeRemoteTile(remoteUserId);
      state.call.peers.delete(remoteUserId);
    }
  };
  state.call.peers.set(remoteUserId, peer);
  return peer;
}

async function createOffer(remoteUserId) {
  const peer = ensurePeer(remoteUserId);
  if (peer.signalingState !== "stable") return;
  const offer = await peer.createOffer();
  await peer.setLocalDescription(offer);
  state.socket.emit("webrtc:signal", { groupId: state.currentGroupId, targetUserId: remoteUserId, signal: { type: "offer", sdp: peer.localDescription } });
}

async function handleSignal(fromUserId, signal) {
  if (!signal) return;
  if (!state.call.localStream && signal.type !== "ice-candidate") {
    showToast("Video darsga kirish uchun siz ham 'Video darsga qo‘shilish' tugmasini bosing.");
    return;
  }
  const peer = ensurePeer(fromUserId);
  if (signal.type === "offer") {
    await peer.setRemoteDescription(new RTCSessionDescription(signal.sdp));
    const answer = await peer.createAnswer();
    await peer.setLocalDescription(answer);
    state.socket.emit("webrtc:signal", { groupId: state.currentGroupId, targetUserId: fromUserId, signal: { type: "answer", sdp: peer.localDescription } });
  } else if (signal.type === "answer") {
    await peer.setRemoteDescription(new RTCSessionDescription(signal.sdp));
  } else if (signal.type === "ice-candidate" && signal.candidate) {
    try {
      await peer.addIceCandidate(signal.candidate);
    } catch (error) {
      console.warn("ICE candidate error", error);
    }
  }
}

function mountRemoteVideo(userId, stream) {
  const grid = document.getElementById("video-grid");
  if (!grid) return;
  let tile = grid.querySelector(`[data-video="${CSS.escape(userId)}"]`);
  if (!tile) {
    tile = document.createElement("div");
    tile.className = "video-tile";
    tile.dataset.video = userId;
    tile.innerHTML = `<div class="video-label">${escapeHtml(userId)}</div>`;
    grid.appendChild(tile);
  }
  let video = tile.querySelector("video");
  if (!video) {
    video = document.createElement("video");
    video.autoplay = true;
    video.playsInline = true;
    tile.prepend(video);
  }
  video.srcObject = stream;
}

function removeRemoteTile(userId) {
  const tile = document.querySelector(`[data-video="${CSS.escape(userId)}"]`);
  if (tile) tile.remove();
}

function cleanupCall() {
  if (state.socket && state.currentGroupId && state.call.active) {
    state.socket.emit("call:leave", { groupId: state.currentGroupId });
  }
  if (state.call.localStream) {
    state.call.localStream.getTracks().forEach((track) => track.stop());
    state.call.localStream = null;
  }
  for (const connection of state.call.peers.values()) {
    connection.close();
  }
  state.call.peers.clear();
  state.call.active = false;
}

function bindUploadInputs() {
  document.querySelectorAll("[data-upload-target]").forEach((input) => {
    input.addEventListener("change", async (event) => {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      const targetId = event.target.dataset.uploadTarget;
      const target = document.getElementById(targetId);
      try {
        const url = await uploadFile(file);
        if (target) target.value = url;
        showToast("Media yuklandi.");
      } catch (error) {
        showToast(error.message || "Media yuklashda xatolik.");
      }
    });
  });
}

function appendComposeModal() {
  if (document.getElementById("compose-modal")) return;
  const modal = document.createElement("div");
  modal.id = "compose-modal";
  modal.className = "modal-backdrop hidden";
  modal.innerHTML = `
    <div class="compose-modal">
      <header class="compose-header">
        <h3>Yangi chat</h3>
        <button class="btn btn-soft" data-action="close-compose" aria-label="Yopish">✕</button>
      </header>
      <div class="compose-body">
        <form data-form="compose" class="compose-form">
          <input class="input" name="q" placeholder="Guruh yoki odam nomi..." autocomplete="off" />
          <textarea class="textarea" name="message" placeholder="Xabar..." rows="4"></textarea>
          <div class="toolbar" style="justify-content:flex-end">
            <button class="btn btn-secondary" type="button" data-action="close-compose">Bekor</button>
            <button class="btn btn-primary" type="submit">Yaratish</button>
          </div>
        </form>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  const form = modal.querySelector('[data-form="compose"]');
  form.addEventListener("submit", async function (e) {
    e.preventDefault();
    await handleComposeSubmit(form);
  });
  modal.addEventListener("click", (e) => {
    if (e.target === modal && !modal.classList.contains("hidden")) closeComposeModal();
  });
}

function openComposeModal() {
  appendComposeModal();
  const modal = document.getElementById("compose-modal");
  modal.classList.remove("hidden");
  const input = modal.querySelector('[name="q"]');
  if (input) input.focus();
}

function closeComposeModal() {
  const modal = document.getElementById("compose-modal");
  if (!modal) return;
  modal.classList.add("hidden");
}

async function handleComposeSubmit(form) {
  const data = formToObject(form);
  closeComposeModal();
  if (data.q) {
    window.location.href = `/chats.html?q=${encodeURIComponent(data.q)}`;
    return;
  }
  showToast("Iltimos, guruh/foydalanuvchi nomini kiriting.");
}

async function uploadFile(file) {
  const sign = await api("/api/cloudinary/sign", { method: "POST", body: JSON.stringify({ folder: "cliffs" }) });
  const form = new FormData();
  form.append("file", file);
  form.append("api_key", sign.apiKey);
  form.append("timestamp", String(sign.timestamp));
  form.append("signature", sign.signature);
  form.append("folder", sign.folder);
  form.append("public_id", sign.publicId);
  const response = await fetch(`https://api.cloudinary.com/v1_1/${sign.cloudName}/auto/upload`, { method: "POST", body: form });
  const payload = await response.json();
  if (!response.ok) throw new Error((payload.error && payload.error.message) || "Cloudinary upload failed");
  return payload.secure_url;
}

function formToObject(form) {
  return Object.fromEntries(new FormData(form).entries());
}

async function api(url, options = {}) {
  const headers = new Headers(options.headers || {});
  const token = localStorage.getItem("cliffsToken");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (!(options.body instanceof FormData) && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(url, { ...options, headers });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.ok === false) throw new Error(payload.message || "So‘rov bajarilmadi.");
  return Object.prototype.hasOwnProperty.call(payload, "data") ? payload.data : payload;
}

function applyTheme(theme) {
  const root = document.documentElement;
  if (!theme) return;
  Object.entries(theme).forEach(([key, value]) => root.style.setProperty(`--${key}`, value));
}

function showToast(message) {
  const host = document.getElementById("toast-host");
  if (!host) return;
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = message;
  host.appendChild(toast);
  window.setTimeout(() => toast.remove(), 3200);
}

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function escapeAttribute(value) {
  return escapeHtml(value);
}

function getParam(name) {
  return new URLSearchParams(window.location.search).get(name);
}

function formatDate(value) {
  if (!value) return "";
  return new Intl.DateTimeFormat("uz-UZ", { dateStyle: "medium" }).format(new Date(value));
}

function formatDateTime(value) {
  if (!value) return "";
  return new Intl.DateTimeFormat("uz-UZ", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function toDateTimeLocal(value) {
  if (!value) return "";
  const date = new Date(value);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}
