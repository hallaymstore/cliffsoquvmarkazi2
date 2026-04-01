(() => {
  if (window.__cliffsRefineLoaded) return;
  window.__cliffsRefineLoaded = true;

  const ui = {
    sidebarCollapsed: localStorage.getItem("cliffsSidebarCollapsed") === "1",
    drawerOpen: false,
    parentLinks: [],
    parentSearchResults: [],
    parentSearchTimer: null
  };

  const PAGE_META = {
    index: { title: "Cliffs o'quv markazi", subtitle: "Qarshi uchun zamonaviy, tartibli va telefonga mos ta'lim muhiti." },
    about: { title: "Markaz haqida", subtitle: "Cliffs jamoasi, yondashuvi va ta'lim muhiti haqida qisqacha." },
    teachers: { title: "O'qituvchilar", subtitle: "Har bir ustozning tajribasi, yo'nalishi va guruhlari bir joyda." },
    teacher: { title: "Ustoz profili", subtitle: "Ustoz haqida to'liq tavsif, fan va guruh ma'lumotlari." },
    login: { title: "Tizimga kirish", subtitle: "Akkauntingiz orqali guruhlar, darslar va jadvalni kuzating." },
    register: { title: "Ro'yxatdan o'tish", subtitle: "Fan, ustoz va guruhni tanlab tez ro'yxatdan o'ting." },
    dashboard: { title: "Shaxsiy sahifa", subtitle: "Bugungi darslar, jadval va asosiy ko'rsatkichlar shu yerda." },
    home: { title: "Shaxsiy sahifa", subtitle: "Sizga tegishli guruhlar va yaqin darslar shu sahifada." },
    groups: { title: "Guruhlar", subtitle: "Fan va ustoz bo'yicha guruhlarni qulay tartibda ko'rib chiqing." },
    group: { title: "Guruh xonasi", subtitle: "Yozishmalar, videodars va guruh tarkibi bir joyda jamlangan." },
    chats: { title: "Guruh suhbatlari", subtitle: "O'zingizga tegishli guruhlardagi yozishmalarni tartibli ko'rinishda boshqaring." },
    chat: { title: "Suhbat xonasi", subtitle: "Faqat o'z guruhingiz bilan yozishma va videodarslar." },
    schedule: { title: "Jadval", subtitle: "Barcha dars vaqtlarini sodda va aniq ko'rinishda kuzating." },
    lessons: { title: "Darslar", subtitle: "Materiallar, vazifalar va dars tafsilotlari bir sahifada." },
    lesson: { title: "Dars tafsiloti", subtitle: "Dars mazmuni, materiallar va uyga vazifa shu yerda." },
    profile: { title: "Profil", subtitle: "Profilni yangilang, saqlang va boshqa foydalanuvchilarni ko'ring." },
    "parent-guard": { title: "Ota-ona nazorati", subtitle: "Farzandingizning guruhlari va faolligini kuzating." },
    student: { title: "O'quvchi sahifasi", subtitle: "O'quvchi uchun guruhlar, jadval va darslarga tez kirish." },
    admin: { title: "Markaz boshqaruvi", subtitle: "Sayt ko'rinishi, foydalanuvchilar va o'quv jarayonini boshqaring." },
    search: { title: "Qidiruv", subtitle: "Ustoz, guruh va o'quvchilarni tez topish uchun yagona sahifa." }
  };

  const baseLoadPageData = loadPageData;
  const baseInitPage = initPage;
  const baseHandleClick = handleClick;
  const baseHandleSubmit = handleSubmit;
  const basePopulateAdminForm = populateAdminForm;

  loadPageData = async function refinedLoadPageData(currentPage) {
    const data = await baseLoadPageData(currentPage);
    if (currentPage === "group" || currentPage === "chat") {
      try {
        const endpoint = state.bootstrap.sessionUser ? "/api/groups" : "/api/public/groups";
        const availableGroups = await api(endpoint);
        if (data && typeof data === "object" && !Array.isArray(data)) {
          return { ...data, availableGroups };
        }
        return { group: data || null, fullAccess: Boolean(data && data.fullAccess), availableGroups };
      } catch (error) {
        console.warn("Group sidebar data unavailable", error);
      }
    }
    return data;
  };

  render = function refinedRender() {
    const settings = state.bootstrap.settings;
    const user = state.bootstrap.sessionUser;
    const meta = PAGE_META[page] || PAGE_META.index;
    appRoot.innerHTML = `
      <div class="site-shell${ui.sidebarCollapsed ? " is-sidebar-collapsed" : ""}">
        ${renderSidebar(settings, user)}
        <div class="site-stage">
          ${renderTopbar(meta, user)}
          <main class="page">
            ${renderPage(page, state.pageData)}
          </main>
          ${renderFooter(settings)}
        </div>
      </div>
      ${renderMobileDrawer(settings, user)}
      <div class="toast-host" id="toast-host"></div>
    `;
  };

  initPage = async function refinedInitPage() {
    await baseInitPage();
    enhanceConversationFilters();
    if (page === "admin") {
      enhanceAdminPage();
    }
    syncDrawer();
  };

  handleClick = async function refinedHandleClick(event) {
    const actionElement = event.target.closest("[data-action]");
    if (!actionElement) {
      return;
    }

    const action = actionElement.dataset.action;
    if (action === "toggle-sidebar") {
      event.preventDefault();
      ui.sidebarCollapsed = !ui.sidebarCollapsed;
      localStorage.setItem("cliffsSidebarCollapsed", ui.sidebarCollapsed ? "1" : "0");
      const shell = document.querySelector(".site-shell");
      if (shell) shell.classList.toggle("is-sidebar-collapsed", ui.sidebarCollapsed);
      return;
    }

    if (action === "open-drawer" || action === "close-drawer") {
      event.preventDefault();
      ui.drawerOpen = action === "open-drawer";
      syncDrawer();
      return;
    }

    if (action === "parent-add") {
      event.preventDefault();
      addParentLink(actionElement.dataset.id);
      return;
    }

    if (action === "parent-remove") {
      event.preventDefault();
      removeParentLink(actionElement.dataset.id);
      return;
    }

    await baseHandleClick(event);
    if (action === "logout") {
      ui.drawerOpen = false;
    }
  };

  handleSubmit = async function refinedHandleSubmit(event) {
    const form = event.target;
    if (form && form.dataset.form === "user") {
      syncParentHiddenInput(form);
    }
    await baseHandleSubmit(event);
  };

  populateAdminForm = function refinedPopulateAdminForm(action, payload) {
    basePopulateAdminForm(action, payload);
    if (action === "edit-user") {
      try {
        const data = JSON.parse(payload || "{}");
        const form = document.querySelector('[data-form="user"]');
        if (form && form.elements.username) {
          form.elements.username.value = data.username || "";
        }
      } catch (error) {
        console.warn("User payload parse failed", error);
      }
      syncUserFormEnhancements();
    }
  };

  window.addEventListener("resize", () => {
    if (window.innerWidth > 1040 && ui.drawerOpen) {
      ui.drawerOpen = false;
      syncDrawer();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && ui.drawerOpen) {
      ui.drawerOpen = false;
      syncDrawer();
    }
  });

  function renderSidebar(settings, user) {
    return `
      <aside class="site-sidebar">
        <div class="sidebar-brand">
          <div class="brand-mark">${escapeHtml((settings.brand.name || "C").slice(0, 1))}</div>
          <div class="brand-copy">
            <strong>${escapeHtml(settings.brand.name || "Cliffs")}</strong>
            <span>${escapeHtml(settings.brand.tagline || "Ta'lim markazi")}</span>
          </div>
        </div>
        <nav class="sidebar-nav">
          ${renderSidebarSections(user)}
        </nav>
        <div class="sidebar-footer">
          <div class="sidebar-quick">
            <strong>Cliffs ta'lim muhiti</strong>
            <p class="helper">Guruhlar, videodarslar, jadval va ota-ona nazorati bir joyda.</p>
          </div>
          ${
            user
              ? `
                <a class="sidebar-user" href="/profile.html">
                  <div class="avatar"><img src="${escapeHtml(user.avatarUrl || "")}" alt="${escapeHtml(user.fullName || "User")}" /></div>
                  <div class="sidebar-user-copy">
                    <strong>${escapeHtml(user.fullName || "Foydalanuvchi")}</strong>
                    <span>@${escapeHtml(user.username || user.role || "cliffs")}</span>
                  </div>
                </a>
              `
              : `
                <div class="sidebar-user">
                  <div class="avatar"><img src="https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=200&q=80" alt="Cliffs" /></div>
                  <div class="sidebar-user-copy">
                    <strong>Onlayn qabul</strong>
                    <span>Kirish yoki ro'yxatdan o'tish</span>
                  </div>
                </div>
              `
          }
        </div>
      </aside>
    `;
  }

  function renderTopbar(meta, user) {
    return `
      <header class="topbar">
        <div class="container">
          <div class="topbar-row">
            <div class="topbar-main">
              <button class="topbar-icon-btn desktop-only" type="button" data-action="toggle-sidebar" aria-label="Bo'limlar">
                <i class="ph ph-sidebar-simple"></i>
              </button>
              <div class="topbar-copy">
                <h1>${escapeHtml(meta.title)}</h1>
                <p>${escapeHtml(meta.subtitle)}</p>
              </div>
            </div>
            <div class="topbar-actions topbar-desktop-actions">
              <a class="btn btn-soft topbar-search-btn" href="/search.html"><i class="ph ph-magnifying-glass"></i><span>Qidiruv</span></a>
              ${
                user
                  ? `
                    <div class="topbar-user-pill">
                      <div class="avatar"><img src="${escapeHtml(user.avatarUrl || "")}" alt="${escapeHtml(user.fullName || "User")}" /></div>
                      <div>
                        <strong>${escapeHtml(user.fullName || "Foydalanuvchi")}</strong>
                        <div class="helper">@${escapeHtml(user.username || user.role || "cliffs")}</div>
                      </div>
                    </div>
                    <button class="btn btn-primary" data-action="logout">Chiqish</button>
                  `
                  : `
                    <a class="btn btn-secondary" href="/login.html">Kirish</a>
                    <a class="btn btn-primary" href="/register.html">Ro'yxatdan o'tish</a>
                  `
              }
            </div>
            <button class="topbar-icon-btn mobile-only" type="button" data-action="open-drawer" aria-label="Menyu">
              <i class="ph ph-list"></i>
            </button>
          </div>
        </div>
      </header>
    `;
  }

  function renderMobileDrawer(settings, user) {
    return `
      <div class="mobile-drawer${ui.drawerOpen ? " is-open" : ""}" id="mobile-drawer">
        <button class="mobile-drawer-backdrop" type="button" data-action="close-drawer" aria-label="Close"></button>
        <div class="mobile-drawer-panel">
          <div class="sidebar-brand">
            <div class="brand-mark">${escapeHtml((settings.brand.name || "C").slice(0, 1))}</div>
            <div class="brand-copy">
              <strong>${escapeHtml(settings.brand.name || "Cliffs")}</strong>
              <span>${escapeHtml(settings.brand.tagline || "Ta'lim markazi")}</span>
            </div>
          </div>
          <nav class="sidebar-nav">
            ${renderSidebarSections(user)}
          </nav>
          <div class="toolbar">
            ${
              user
                ? `<a class="btn btn-soft" href="/profile.html">Profil</a><button class="btn btn-primary" data-action="logout">Chiqish</button>`
                : `<a class="btn btn-secondary" href="/login.html">Kirish</a><a class="btn btn-primary" href="/register.html">Ro'yxatdan o'tish</a>`
            }
          </div>
        </div>
      </div>
    `;
  }

  function renderSidebarSections(user) {
    return getSidebarSections(user)
      .map(
        (section) => `
          <div>
            <div class="sidebar-section-title">${escapeHtml(section.title)}</div>
            ${section.links.map((link) => renderSidebarLink(link)).join("")}
          </div>
        `
      )
      .join("");
  }

  function renderSidebarLink(link) {
    const isActive = link.pages.includes(page);
    return `
      <a class="sidebar-link${isActive ? " is-active" : ""}" href="${link.href}">
        <i class="ph ${escapeHtml(link.icon)}"></i>
        <span>${escapeHtml(link.label)}</span>
      </a>
    `;
  }

  function getSidebarSections(user) {
    const sections = [
      {
        title: "Navigatsiya",
        links: [
          { href: "/index.html", label: "Bosh sahifa", icon: "ph-house-line", pages: ["index"] },
          { href: "/about.html", label: "Markaz haqida", icon: "ph-buildings", pages: ["about"] },
          { href: "/teachers.html", label: "O'qituvchilar", icon: "ph-chalkboard-teacher", pages: ["teachers", "teacher"] }
        ]
      },
      {
        title: "O'quv oqimi",
        links: [
          { href: "/groups.html", label: "Guruhlar", icon: "ph-chats-circle", pages: ["groups", "group", "chat"] },
          { href: "/schedule.html", label: "Jadval", icon: "ph-calendar-blank", pages: ["schedule"] },
          { href: "/lessons.html", label: "Darslar", icon: "ph-book-open-text", pages: ["lessons", "lesson"] },
          { href: "/search.html", label: "Qidiruv", icon: "ph-magnifying-glass", pages: ["search"] }
        ]
      }
    ];

    if (!user) {
      sections.push({
        title: "Akkaunt",
        links: [
          { href: "/login.html", label: "Kirish", icon: "ph-sign-in", pages: ["login"] },
          { href: "/register.html", label: "Ro'yxatdan o'tish", icon: "ph-user-plus", pages: ["register"] }
        ]
      });
      return sections;
    }

    const workspaceLinks = [
      { href: "/dashboard.html", label: "Shaxsiy sahifa", icon: "ph-squares-four", pages: ["dashboard", "home"] },
      { href: "/chats.html", label: "Guruh suhbatlari", icon: "ph-chat-circle-dots", pages: ["chats"] },
      { href: "/profile.html", label: "Profil", icon: "ph-user-circle", pages: ["profile", "student"] }
    ];

    if (user.role === "parent") {
      workspaceLinks.push({ href: "/parent-guard.html", label: "Ota-ona nazorati", icon: "ph-shield-checkered", pages: ["parent-guard"] });
    }

    if (user.role === "admin") {
      workspaceLinks.push({ href: "/admin.html", label: "Admin panel", icon: "ph-sliders-horizontal", pages: ["admin"] });
    }

    sections.push({ title: "Mening sahifam", links: workspaceLinks });
    return sections;
  }

  function syncDrawer() {
    const drawer = document.getElementById("mobile-drawer");
    if (drawer) {
      drawer.classList.toggle("is-open", ui.drawerOpen);
    }
  }

  function enhanceConversationFilters() {
    document.querySelectorAll("[data-conversation-filter]").forEach((input) => {
      if (input.dataset.bound === "1") return;
      input.dataset.bound = "1";
      input.addEventListener("input", () => {
        const query = input.value.trim().toLowerCase();
        const scope = input.closest("[data-conversation-scope]");
        if (!scope) return;
        scope.querySelectorAll("[data-search]").forEach((item) => {
          const match = !query || (item.dataset.search || "").includes(query);
          item.hidden = !match;
        });
      });
    });
  }

  renderGroups = function refinedRenderGroups(data) {
    const items = Array.isArray(data) ? data : data && Array.isArray(data.groups) ? data.groups : [];
    if (!items.length) {
      return renderGuard("Hozircha guruhlar topilmadi.");
    }

    const activeId = getParam("id") || items[0].id;
    const activeGroup = items.find((item) => item.id === activeId) || items[0];
    const targetLabel = state.bootstrap.sessionUser ? "Guruh xonasiga kirish" : "Ro'yxatdan o'tish";
    const targetHref = state.bootstrap.sessionUser ? `/group.html?id=${encodeURIComponent(activeGroup.id)}` : "/register.html";

    return `
      <section class="section">
        <div class="container academy-layout">
          <aside class="card academy-rail" data-conversation-scope>
            <div class="academy-rail-head">
              <div class="eyebrow">Guruhlar katalogi</div>
              <h3>Yo'nalishlar ro'yxati</h3>
              <p class="helper">Fan, ustoz va daraja bo'yicha o'zingizga mos guruhni tanlang.</p>
            </div>
            <div class="messenger-search">
              <i class="ph ph-magnifying-glass"></i>
              <input type="search" placeholder="Guruh yoki fan qidiring" data-conversation-filter />
            </div>
            <div class="conversation-list">
              ${items.map((group) => renderConversationItem(group, activeGroup.id, "/groups.html")).join("")}
            </div>
          </aside>
          <section class="card academy-showcase">
            ${renderAcademyHero(activeGroup, {
              primaryHref: targetHref,
              primaryLabel: targetLabel,
              secondaryHref: activeGroup.teacher ? `/teacher.html?id=${encodeURIComponent(activeGroup.teacher.id)}` : "/teachers.html",
              secondaryLabel: activeGroup.teacher ? "Ustoz profili" : "Ustozlarni ko'rish"
            })}
            <div class="academy-showcase-body">
              <div class="academy-panel-grid">
                <article class="academy-panel">
                  <span class="academy-kicker">Guruh haqida</span>
                  <h3>${escapeHtml(activeGroup.name)}</h3>
                  <p>${escapeHtml(activeGroup.description || "Bu guruh uchun tavsif hali kiritilmagan.")}</p>
                </article>
                <article class="academy-panel">
                  <span class="academy-kicker">Ta'lim shakli</span>
                  <h3>${escapeHtml(activeGroup.mode || "Aralash")}</h3>
                  <p>${escapeHtml(activeGroup.roomName || "Cliffs o'quv xonasi")} · ${escapeHtml(String(activeGroup.studentCount || 0))} nafar o'quvchi</p>
                </article>
              </div>
              <div class="academy-note-card">
                <strong>A'zo bo'lgach nimalar ochiladi?</strong>
                <p>Faqat shu guruh ichida yozishmalar, videodarslar, jadval va materiallar bilan ishlaysiz.</p>
              </div>
            </div>
          </section>
          <aside class="card academy-side">
            ${renderAcademySide(activeGroup, "groups")}
          </aside>
        </div>
      </section>
    `;
  };

  renderLanding = function refinedRenderLanding() {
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
            <div class="eyebrow"><i class="ph ph-map-pin"></i> Qarshi shahri uchun zamonaviy o'quv markazi</div>
            <h2 class="title">${escapeHtml(settings.hero.title)}</h2>
            <p class="subtitle">${escapeHtml(settings.hero.subtitle)}</p>
            <div class="hero-actions">
              <a class="btn btn-primary" href="/register.html">${escapeHtml(settings.hero.primaryCta || "Guruh tanlash")}</a>
              <a class="btn btn-secondary" href="/teachers.html">${escapeHtml(settings.hero.secondaryCta || "O'qituvchilarni ko'rish")}</a>
            </div>
            <div class="stat-row">
              ${settings.hero.stats.map((item) => `<div class="stat-card"><strong>${escapeHtml(item.value)}</strong><span>${escapeHtml(item.label)}</span></div>`).join("")}
            </div>
          </div>
          <div class="glass-card">
            <h3>Cliffs'da sizni nimalar kutadi?</h3>
            <ul>
              <li><span>Fanlar bo'yicha guruhlar</span><strong>ustoz va daraja bilan</strong></li>
              <li><span>Masofaviy videodarslar</span><strong>o'qituvchi va o'quvchi uchun</strong></li>
              <li><span>Ota-ona kuzatuvi</span><strong>farzand natijalari bilan</strong></li>
              <li><span>Markaz boshqaruvi</span><strong>rang, rasm va jadval nazorati</strong></li>
            </ul>
          </div>
        </div>
      </section>

      <section class="section">
        <div class="container">
          <div class="section-head">
            <div>
              <div class="eyebrow">Nega aynan Cliffs</div>
              <h3 class="title" style="font-size:clamp(1.8rem,3vw,3rem)">Bitta markaz, tartibli ta'lim muhiti</h3>
              <p class="subtitle">${escapeHtml(state.bootstrap.settings.about.story)}</p>
            </div>
          </div>
          <div class="metric-row">
            <div class="metric-card"><strong>${stats.teachers}</strong><span>Faol ustoz</span></div>
            <div class="metric-card"><strong>${stats.students}</strong><span>Faol o'quvchi</span></div>
            <div class="metric-card"><strong>${stats.groups}</strong><span>Shakllangan guruh</span></div>
            <div class="metric-card"><strong>${stats.lessons}</strong><span>Yaqin darslar</span></div>
          </div>
        </div>
      </section>

      <section class="section">
        <div class="container">
          <div class="section-head">
            <div>
              <div class="eyebrow">Yo'nalishlar</div>
              <h3 class="title" style="font-size:clamp(1.7rem,3vw,2.8rem)">O'zingizga mos guruh va ustozni tanlang</h3>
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
              <div class="eyebrow">Ustozlar</div>
              <h3 class="title" style="font-size:clamp(1.7rem,3vw,2.8rem)">Natijaga olib boradigan tajribali ustozlar</h3>
            </div>
            <a class="btn btn-soft" href="/teachers.html">Barchasini ko'rish</a>
          </div>
          <div class="grid grid-3">
            ${featuredTeachers.map(renderTeacherCard).join("")}
          </div>
        </div>
      </section>

      <section class="section">
        <div class="container panel-layout">
          <div class="card">
            <div class="eyebrow">Ota-onalar uchun</div>
            <h3>Farzandingiz ta'limini kuzatib boring</h3>
            <p class="helper">Har bir ota-ona uchun alohida kirish ma'lumoti beriladi. Shu orqali guruhlar, davomati, natijalari va dars jadvali ko'rinadi.</p>
          </div>
          <div class="card">
            <div class="eyebrow">Markaz boshqaruvi</div>
            <h3>Ko'rinishdan tortib dars jadvaligacha bir joyda boshqariladi</h3>
            <p class="helper">Ranglar, rasmlar, guruhlar, darslar, ota-ona akkauntlari va boshqa kerakli ma'lumotlar shu bo'limda saqlanadi.</p>
            <div class="toolbar">
              <a class="btn btn-primary" href="/admin.html">Boshqaruv sahifasini ochish</a>
            </div>
          </div>
        </div>
      </section>

      <section class="section">
        <div class="container">
          <div class="section-head">
            <div>
              <div class="eyebrow">Fikrlar</div>
              <h3 class="title" style="font-size:clamp(1.7rem,3vw,2.8rem)">Ishonch bag'ishlaydigan tajribalar</h3>
            </div>
          </div>
          <div class="grid grid-3">
            ${settings.testimonials.map((item) => `<div class="card"><div class="eyebrow">${escapeHtml(formatRoleLabel(item.role))}</div><p style="font-size:1.05rem; line-height:1.8;">${escapeHtml(item.quote)}</p><strong>${escapeHtml(item.name)}</strong></div>`).join("")}
          </div>
        </div>
      </section>
    `;
  };

  renderAbout = function refinedRenderAbout() {
    const settings = state.bootstrap.settings;
    const features = [
      "Har bir guruh uchun alohida ustoz va aniq jadval",
      "Masofaviy videodars va guruh yozishmalari",
      "Ota-onalar uchun qulay kuzatuv sahifasi",
      "Telefonga mos va tartibli foydalanish muhiti"
    ];
    return `
      <section class="section">
        <div class="container panel-layout">
          <div class="card">
            <div class="eyebrow">Biz haqimizda</div>
            <h2 class="title" style="font-size:clamp(1.8rem,3vw,3rem)">Qarshidagi zamonaviy va ishonchli o'quv markazi</h2>
            <p class="subtitle">${escapeHtml(settings.about.story)}</p>
            <p class="helper">${escapeHtml(settings.about.mission)}</p>
          </div>
          <div class="card">
            <div class="eyebrow">Afzalliklar</div>
            <div class="list">
              ${features.map((feature) => `<div class="list-card">${escapeHtml(feature)}</div>`).join("")}
            </div>
          </div>
        </div>
      </section>
    `;
  };

  renderDashboard = function refinedRenderDashboard(data) {
    if (!state.bootstrap.sessionUser) return renderGuard("Shaxsiy sahifani ko'rish uchun tizimga kiring.", "/login.html", "Kirish");
    if (!data) return renderGuard("Sahifa ma'lumoti topilmadi.");
    return `
      <section class="section">
        <div class="container">
          <div class="section-head">
            <div>
              <div class="eyebrow">${escapeHtml(formatRoleLabel(data.role))}</div>
              <h2 class="title" style="font-size:clamp(1.9rem,3vw,3rem)">${escapeHtml(data.user.fullName)} uchun shaxsiy sahifa</h2>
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
                <h3 style="margin:0">Biriktirilgan barcha guruhlar</h3>
              </div>
            </div>
            <div class="grid grid-2">
              ${(data.groups || []).map(renderGroupCard).join("") || renderEmpty("Hozircha guruh biriktirilmagan.")}
            </div>
          </div>
          <div class="card">
            <div class="eyebrow">Yaqin darslar</div>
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
              <div><div class="eyebrow">Farzandlar</div><h3 style="margin:0">Kuzatilayotgan o'quvchilar</h3></div>
            </div>
            <div class="grid grid-2">
              ${data.children.map((child) => `<div class="card"><div class="duo"><div class="avatar"><img src="${escapeHtml(child.profile.avatarUrl)}" alt="${escapeHtml(child.profile.fullName)}"></div><div><strong>${escapeHtml(child.profile.fullName)}</strong><p class="helper">${escapeHtml(child.profile.headline || "")}</p></div></div><div class="tag-row"><span class="tag">Natija ${escapeHtml(String(child.profile.progressScore))}%</span><span class="tag">Davomat ${escapeHtml(String(child.profile.attendanceRate))}%</span></div><div class="list">${child.groups.map((group) => `<div class="list-card">${escapeHtml(group.name)}</div>`).join("")}</div></div>`).join("")}
            </div>
          </div>
        </section>` : ""}
    `;
  };

  renderLesson = function refinedRenderLesson(item) {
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
            <h3>Uyga vazifa</h3>
            <p class="helper">${escapeHtml(item.homework || "Uyga vazifa hali kiritilmagan.")}</p>
            ${item.resourceUrl ? `<a class="btn btn-primary" target="_blank" rel="noreferrer" href="${escapeHtml(item.resourceUrl)}">Materialni ochish</a>` : ""}
          </div>
        </div>
      </section>
    `;
  };

  renderChats = function refinedRenderChats(data) {
    if (!state.bootstrap.sessionUser) {
      return renderGuard("Guruh suhbatlarini ko'rish uchun tizimga kiring.", "/login.html", "Kirish");
    }

    const items = Array.isArray(data) ? data : data && Array.isArray(data.groups) ? data.groups : [];
    if (!items.length) {
      return renderGuard("Sizga biriktirilgan guruh suhbatlari hali yo'q.", "/groups.html", "Guruhlarni ko'rish");
    }

    const activeId = getParam("id") || items[0].id;
    const activeGroup = items.find((item) => item.id === activeId) || items[0];

    return `
      <section class="section">
        <div class="container academy-layout">
          <aside class="card academy-rail" data-conversation-scope>
            <div class="academy-rail-head">
              <div class="eyebrow">Mening guruhlarim</div>
              <h3>Suhbatlar ro'yxati</h3>
              <p class="helper">Siz biriktirilgan guruhlar bilan bog'liq yozishmalar shu yerda jamlangan.</p>
            </div>
            <div class="messenger-search">
              <i class="ph ph-chat-circle-dots"></i>
              <input type="search" placeholder="Mening guruhlarim ichidan qidiring" data-conversation-filter />
            </div>
            <div class="conversation-list">
              ${items.map((group) => renderConversationItem(group, activeGroup.id, "/chats.html")).join("")}
            </div>
          </aside>
          <section class="card academy-showcase">
            ${renderAcademyHero(activeGroup, {
              primaryHref: `/chat.html?id=${encodeURIComponent(activeGroup.id)}`,
              primaryLabel: "Suhbatni ochish",
              secondaryHref: `/group.html?id=${encodeURIComponent(activeGroup.id)}`,
              secondaryLabel: "Guruh sahifasi"
            })}
            <div class="academy-showcase-body">
              <div class="academy-panel-grid">
                <article class="academy-panel">
                  <span class="academy-kicker">Guruh tavsifi</span>
                  <h3>${escapeHtml(activeGroup.name)}</h3>
                  <p>${escapeHtml(activeGroup.description || "Tavsif hali kiritilmagan.")}</p>
                </article>
                <article class="academy-panel">
                  <span class="academy-kicker">Suhbat tartibi</span>
                  <h3>Faqat a'zolar uchun</h3>
                  <p>Faqat shu guruhga biriktirilgan o'quvchilar va ustoz yozisha oladi hamda videodarsga kira oladi.</p>
                </article>
              </div>
              <div class="academy-note-card">
                <strong>Bugungi oqim</strong>
                <p>Suhbatlar, dars eslatmalari va videodarsga kirish havolalari shu guruh xonasida jamlanadi.</p>
              </div>
            </div>
          </section>
          <aside class="card academy-side">
            ${renderAcademySide(activeGroup, "chats")}
          </aside>
        </div>
      </section>
    `;
  };

  renderGroup = function refinedRenderGroup(data) {
    if (!data) {
      return renderGuard("Guruh ma'lumoti topilmadi.");
    }

    const group = data.group || (data.id ? data : null);
    if (!group) {
      return renderGuard("Guruh ma'lumoti topilmadi.");
    }
    const availableGroups = data.availableGroups || [group];
    const activeId = group.id;

    if (!data.fullAccess) {
      return `
        <section class="section">
          <div class="container messenger-shell">
            <aside class="messenger-column card" data-conversation-scope>
              <div class="messenger-search">
                <i class="ph ph-magnifying-glass"></i>
                <input type="search" placeholder="Guruhlar ichidan qidiring" data-conversation-filter />
              </div>
              <div class="conversation-list">
                ${availableGroups.map((item) => renderConversationItem(item, activeId, `/${page}.html`)).join("")}
              </div>
            </aside>
            <section class="card messenger-main-card">
              <div class="messenger-main-head">
                <div class="duo">
                  <div class="avatar"><img src="${escapeHtml(group.coverUrl || "")}" alt="${escapeHtml(group.name)}" /></div>
                  <div>
                    <div class="eyebrow">${escapeHtml(group.subject || "Guruh")}</div>
                    <h3 style="margin:4px 0 6px">${escapeHtml(group.name)}</h3>
                    <p class="helper">${escapeHtml(group.teacher ? group.teacher.fullName : "Ustoz")} · ${escapeHtml(group.level || "Level")}</p>
                  </div>
                </div>
                <div class="toolbar">
                  <a class="btn btn-secondary" href="/login.html">Kirish</a>
                  <a class="btn btn-primary" href="/register.html">Ro'yxatdan o'tish</a>
                </div>
              </div>
              <div class="messenger-thread">
                <div class="message">
                  <strong>Faqat a'zolar uchun</strong>
                  <div>Chat va video dars shu guruhga tasdiqlangan foydalanuvchilar uchun ochiladi.</div>
                </div>
                <div class="message is-me">
                  <strong>Qanday ishlaydi?</strong>
                  <div>Ro'yxatdan o'tishda fan, ustoz va guruhni tanlaysiz. So'ng aynan shu xona ochiladi.</div>
                </div>
              </div>
              <div class="messenger-compose">
                <div class="toolbar">
                  <a class="btn btn-primary" href="/register.html">Guruhni tanlab kirish</a>
                </div>
              </div>
            </section>
            <aside class="card messenger-detail-card">
              <div class="detail-panel">
                <h4>Guruh tafsiloti</h4>
                <div class="detail-stack">
                  <div class="list-card"><strong>Fan</strong><p class="helper">${escapeHtml(group.subject || "Belgilanmagan")}</p></div>
                  <div class="list-card"><strong>Ustoz</strong><p class="helper">${escapeHtml(group.teacher ? group.teacher.fullName : "Belgilanmagan")}</p></div>
                  <div class="list-card"><strong>Izoh</strong><p class="helper">${escapeHtml(group.description || "Tavsif yo'q")}</p></div>
                </div>
              </div>
            </aside>
          </div>
        </section>
      `;
    }

    return `
      <section class="section">
        <div class="container messenger-shell">
          <aside class="messenger-column card" data-conversation-scope>
            <div class="messenger-search">
              <i class="ph ph-magnifying-glass"></i>
              <input type="search" placeholder="Mening guruhlarim ichidan qidiring" data-conversation-filter />
            </div>
            <div class="conversation-list">
              ${availableGroups.map((item) => renderConversationItem(item, activeId, `/${page}.html`)).join("")}
            </div>
          </aside>
          <section class="card messenger-main-card">
            <div class="messenger-main-head">
              <div class="duo">
                <div class="avatar"><img src="${escapeHtml(group.coverUrl || "")}" alt="${escapeHtml(group.name)}" /></div>
                <div>
                  <div class="eyebrow">${escapeHtml(group.subject || "Guruh")}</div>
                  <h3 style="margin:4px 0 6px">${escapeHtml(group.name)}</h3>
                  <p class="helper">${escapeHtml(group.teacher ? group.teacher.fullName : "Ustoz")} · ${escapeHtml(group.roomName || "Cliffs room")}</p>
                </div>
              </div>
              <div class="toolbar">
                <span class="tag">${escapeHtml(group.level || "Level")}</span>
                <span class="tag">${escapeHtml(group.mode || "Online")}</span>
              </div>
            </div>
            <div class="messenger-thread" id="messages"></div>
            <div class="messenger-compose">
              <form data-form="chat">
                <input class="input" name="text" placeholder="Xabar yozing..." required />
                <button class="btn btn-primary" type="submit">Yuborish</button>
              </form>
            </div>
          </section>
          <aside class="card messenger-detail-card">
            <div class="detail-panel">
              <h4>Video dars</h4>
              <p class="helper">${data.callAllowed ? "Kamera va mikrofon bilan guruh videodarsiga qo'shiling." : "Bu rolda video dars o'chirilgan."}</p>
              ${data.callAllowed ? `<div class="toolbar"><button class="btn btn-primary" type="button" data-action="join-call">Qo'shilish</button><button class="btn btn-soft hidden" type="button" data-action="leave-call" id="leave-call-btn">Chiqish</button></div>` : ""}
              <div class="video-grid" id="video-grid"><div class="video-tile"><div class="video-label">Mahalliy preview</div></div></div>
            </div>
            <div class="detail-panel">
              <h4>Online a'zolar</h4>
              <div class="list" id="presence-list"></div>
            </div>
            <div class="detail-panel">
              <h4>Jadval</h4>
              <div class="list">
                ${(data.schedules || []).map((item) => `<div class="list-card"><strong>${escapeHtml(item.title)}</strong><p class="helper">${escapeHtml(item.day)} · ${escapeHtml(item.startTime)} - ${escapeHtml(item.endTime)} · ${escapeHtml(item.mode)}</p></div>`).join("") || renderEmpty("Jadval kiritilmagan.")}
              </div>
            </div>
            <div class="detail-panel">
              <h4>A'zolar</h4>
              <div class="list">
                ${(data.members || []).map((member) => `<a class="list-card" href="/profile.html?id=${encodeURIComponent(member.id)}"><div class="duo"><div class="avatar"><img src="${escapeHtml(member.avatarUrl || "")}" alt="${escapeHtml(member.fullName)}" /></div><div><strong>${escapeHtml(member.fullName)}</strong><p class="helper">${escapeHtml(member.role)}</p></div></div></a>`).join("") || renderEmpty("A'zolar topilmadi.")}
              </div>
            </div>
          </aside>
        </div>
      </section>
    `;
  };

  function renderConversationItem(group, activeId, basePath) {
    const href = `${basePath}?id=${encodeURIComponent(group.id)}`;
    const teacherName = group.teacher ? group.teacher.fullName : "Ustoz biriktirilmagan";
    const searchValue = [group.name, group.subject, teacherName, group.level].filter(Boolean).join(" ").toLowerCase();
    return `
      <a class="conversation-item${group.id === activeId ? " is-active" : ""}" href="${href}" data-search="${escapeAttribute(searchValue)}">
        <div class="avatar"><img src="${escapeHtml(group.coverUrl || "")}" alt="${escapeHtml(group.name)}" /></div>
        <div class="conversation-item-copy">
          <strong>${escapeHtml(group.name)}</strong>
          <span>${escapeHtml(group.subject || "")} · ${escapeHtml(teacherName)}</span>
          <small>${escapeHtml(group.level || "Daraja belgilanmagan")}</small>
        </div>
        <div class="conversation-badge">${escapeHtml(String(group.studentCount || 0))}</div>
      </a>
    `;
  }

  function renderAcademyHero(group, options = {}) {
    const teacherName = group.teacher ? group.teacher.fullName : "Ustoz biriktirilmagan";
    const primaryHref = options.primaryHref || `/group.html?id=${encodeURIComponent(group.id)}`;
    const primaryLabel = options.primaryLabel || "Batafsil ko'rish";
    const secondaryHref = options.secondaryHref || (group.teacher ? `/teacher.html?id=${encodeURIComponent(group.teacher.id)}` : "/teachers.html");
    const secondaryLabel = options.secondaryLabel || (group.teacher ? "Ustoz profili" : "Ustozlarni ko'rish");

    return `
      <div class="academy-hero">
        <img src="${escapeHtml(group.coverUrl || "")}" alt="${escapeHtml(group.name)}" />
        <div class="academy-hero-overlay"></div>
        <div class="academy-hero-body">
          <div class="academy-hero-copy">
            <div class="academy-pill-row">
              <span class="academy-pill">${escapeHtml(group.subject || "Guruh")}</span>
              <span class="academy-pill is-muted">${escapeHtml(group.level || "Daraja")}</span>
            </div>
            <h2>${escapeHtml(group.name)}</h2>
            <p>${escapeHtml(teacherName)} · ${escapeHtml(group.mode || "Aralash ta'lim")}</p>
            <div class="academy-chip-row">
              ${(group.tags || []).slice(0, 3).map((tag) => `<span class="academy-chip">${escapeHtml(tag)}</span>`).join("")}
              <span class="academy-chip">${escapeHtml(String(group.studentCount || 0))} o'quvchi</span>
            </div>
          </div>
          <div class="academy-hero-actions">
            <div class="academy-mini-stat">
              <span>Ustoz</span>
              <strong>${escapeHtml(teacherName)}</strong>
            </div>
            <a class="btn btn-soft" href="${secondaryHref}">${secondaryLabel}</a>
            <a class="btn btn-primary" href="${primaryHref}">${primaryLabel}</a>
          </div>
        </div>
      </div>
    `;
  }

  function renderAcademySide(group, mode) {
    const teacherName = group.teacher ? group.teacher.fullName : "Belgilanmagan";
    const roomName = group.roomName || "Cliffs o'quv xonasi";
    const statusLabel = mode === "chats" ? "Suhbat faol" : "Qabul ochiq";
    return `
      <div class="detail-panel">
        <h4>Qisqa ma'lumot</h4>
        <div class="detail-stack">
          <div class="list-card"><strong>Fan</strong><p class="helper">${escapeHtml(group.subject || "Belgilanmagan")}</p></div>
          <div class="list-card"><strong>Ustoz</strong><p class="helper">${escapeHtml(teacherName)}</p></div>
          <div class="list-card"><strong>Rejim</strong><p class="helper">${escapeHtml(group.mode || "Aralash")}</p></div>
          <div class="list-card"><strong>Xona</strong><p class="helper">${escapeHtml(roomName)}</p></div>
        </div>
      </div>
      <div class="detail-panel">
        <h4>${mode === "chats" ? "Suhbat oqimi" : "Qo'shilish oqimi"}</h4>
        <div class="detail-stack">
          <div class="list-card">1. Fan va ustoz mosligini ko'rib chiqing.</div>
          <div class="list-card">2. Tanlangan guruhga yoziling yoki suhbatni oching.</div>
          <div class="list-card">3. Jadval, material va videodarslar shu guruhga bog'lanadi.</div>
        </div>
      </div>
      <div class="detail-panel">
        <h4>Holat</h4>
        <div class="detail-stack">
          <div class="list-card"><strong>A'zolar soni</strong><p class="helper">${escapeHtml(String(group.studentCount || 0))} nafar o'quvchi</p></div>
          <div class="list-card"><strong>Holati</strong><p class="helper">${statusLabel}</p></div>
        </div>
      </div>
    `;
  }

  renderSearch = function refinedRenderSearch(data) {
    return `
      <section class="section">
        <div class="container">
          <div class="section-head">
            <div>
              <div class="eyebrow">Qidiruv</div>
              <h2 class="title" style="font-size:clamp(1.8rem,3vw,3rem)">Ustoz, o'quvchi, guruh va dars qidiruvi</h2>
            </div>
          </div>
          <div class="card">
            <form data-form="search" class="toolbar">
              <input class="input" name="q" value="${escapeAttribute(data.query || "")}" placeholder="Masalan: IELTS, Sarvinoz, matematika..." />
              <button class="btn btn-primary" type="submit">Qidirish</button>
            </form>
          </div>
          <div class="grid grid-2" style="margin-top:18px">
            <div class="card"><div class="eyebrow">Ustozlar</div><div class="list">${(data.teachers || []).map(renderSearchTeacher).join("") || renderEmpty("Natija yo'q.")}</div></div>
            <div class="card"><div class="eyebrow">Guruhlar</div><div class="list">${(data.groups || []).map((group) => `<a class="list-card" href="/group.html?id=${encodeURIComponent(group.id)}"><strong>${escapeHtml(group.name)}</strong><p class="helper">${escapeHtml(group.subject)} · ${escapeHtml(group.level)}</p></a>`).join("") || renderEmpty("Natija yo'q.")}</div></div>
            ${state.bootstrap.sessionUser ? `<div class="card"><div class="eyebrow">O'quvchilar</div><div class="list">${(data.students || []).map((student) => `<a class="list-card" href="/profile.html?id=${encodeURIComponent(student.id)}"><strong>${escapeHtml(student.fullName)}</strong><p class="helper">${escapeHtml(student.subject || "")}</p></a>`).join("") || renderEmpty("Natija yo'q.")}</div></div><div class="card"><div class="eyebrow">Darslar</div><div class="list">${(data.lessons || []).map((lesson) => `<a class="list-card" href="/lesson.html?id=${encodeURIComponent(lesson.id)}"><strong>${escapeHtml(lesson.title)}</strong><p class="helper">${escapeHtml(lesson.groupName)}</p></a>`).join("") || renderEmpty("Natija yo'q.")}</div></div>` : ""}
          </div>
        </div>
      </section>
    `;
  };

  renderTeacherCard = function refinedRenderTeacherCard(teacher) {
    return `<article class="card teacher-card"><div class="cover"><img src="${escapeHtml(teacher.avatarUrl || "")}" alt="${escapeHtml(teacher.fullName)}" /></div><div class="eyebrow">${escapeHtml(teacher.subject || "Ustoz")}</div><h3>${escapeHtml(teacher.fullName)}</h3><p class="helper">${escapeHtml(teacher.headline || "")}</p><div class="tag-row"><span class="tag">${escapeHtml(String(teacher.groupCount || 0))} guruh</span><span class="tag">${escapeHtml(String(teacher.studentCount || 0))} o'quvchi</span></div><div class="toolbar"><a class="btn btn-primary" href="/teacher.html?id=${encodeURIComponent(teacher.id)}">Profil</a></div></article>`;
  };

  renderSearchTeacher = function refinedRenderSearchTeacher(teacher) {
    return `<a class="list-card" href="/teacher.html?id=${encodeURIComponent(teacher.id)}"><strong>${escapeHtml(teacher.fullName)}</strong><p class="helper">${escapeHtml(teacher.subject || "Ustoz")}</p></a>`;
  };

  function enhanceAdminPage() {
    const settingsForm = document.querySelector('[data-form="settings"]');
    const userForm = document.querySelector('[data-form="user"]');
    if (!settingsForm || !userForm || !state.pageData) {
      return;
    }

    decorateAdminSections();
    enhanceUserForm(userForm);
    enhanceGroupHelpers();
    syncUserFormEnhancements();
  }

  function decorateAdminSections() {
    const sections = [
      { id: "admin-branding", label: "Branding", form: document.querySelector('[data-form="settings"]') },
      { id: "admin-users", label: "Foydalanuvchilar", form: document.querySelector('[data-form="user"]') },
      { id: "admin-groups", label: "Guruhlar", form: document.querySelector('[data-form="group"]') },
      { id: "admin-schedules", label: "Jadval", form: document.querySelector('[data-form="schedule"]') },
      { id: "admin-lessons", label: "Darslar", form: document.querySelector('[data-form="lesson"]') }
    ].filter((item) => item.form);

    sections.forEach((item) => {
      const section = item.form.closest("section");
      if (!section) return;
      section.id = item.id;
      section.classList.add("admin-section");
      const layout = section.querySelector(".panel-layout");
      if (layout) layout.classList.add("admin-grid");
      section.querySelectorAll(".list").forEach((list) => list.classList.add("compact-list"));
    });

    const headingSection = document.querySelector(".page .section");
    const headingContainer = headingSection && headingSection.querySelector(".container");
    if (!headingContainer || headingContainer.querySelector(".admin-summary")) {
      return;
    }

    const summary = document.createElement("div");
    summary.className = "admin-summary";
    summary.innerHTML = `
      ${renderAdminMetric("Foydalanuvchilar", state.pageData.users.length, "ph-users-three")}
      ${renderAdminMetric("Guruhlar", state.pageData.groups.length, "ph-chats-teardrop")}
      ${renderAdminMetric("Jadval", state.pageData.schedules.length, "ph-calendar-check")}
      ${renderAdminMetric("Darslar", state.pageData.lessons.length, "ph-book-bookmark")}
    `;

    const nav = document.createElement("div");
    nav.className = "admin-nav";
    nav.innerHTML = sections.map((item) => `<a href="#${item.id}">${escapeHtml(item.label)}</a>`).join("");

    headingContainer.append(summary, nav);
  }

  function renderAdminMetric(label, value, icon) {
    return `
      <div class="card">
        <div class="card-header-row">
          <div>
            <div class="eyebrow">${escapeHtml(label)}</div>
            <strong style="font-size:1.7rem">${escapeHtml(String(value))}</strong>
          </div>
          <i class="ph ${escapeHtml(icon)}" style="font-size:1.5rem;color:var(--secondary)"></i>
        </div>
      </div>
    `;
  }

  function enhanceUserForm(form) {
    ensureUsernameField(form);
    ensureParentLinker(form);
    ensureRoleAwareFields(form);

    const roleInput = form.elements.role;
    if (roleInput && roleInput.dataset.bound !== "1") {
      roleInput.dataset.bound = "1";
      roleInput.addEventListener("change", syncUserFormEnhancements);
    }

    form.addEventListener("reset", () => {
      window.setTimeout(() => {
        ui.parentLinks = [];
        ui.parentSearchResults = [];
        syncUserFormEnhancements();
      }, 0);
    });
  }

  function ensureUsernameField(form) {
    if (form.elements.username) return;
    const emailField = form.elements.email && form.elements.email.closest(".field");
    if (!emailField) return;
    const wrapper = document.createElement("div");
    wrapper.className = "field";
    wrapper.innerHTML = '<label>Username</label><input class="input" name="username" placeholder="masalan: azizbek" />';
    emailField.insertAdjacentElement("afterend", wrapper);
  }

  function ensureRoleAwareFields(form) {
    const groupField = form.elements.groupIds && form.elements.groupIds.closest(".field");
    if (groupField) {
      groupField.classList.add("role-only");
      groupField.dataset.role = "student";
    }
    const linkedField = form.elements.linkedStudentIds && form.elements.linkedStudentIds.closest(".field");
    if (linkedField) {
      linkedField.classList.add("role-only");
      linkedField.dataset.role = "parent";
      linkedField.hidden = true;
    }
  }

  function ensureParentLinker(form) {
    const linkedInput = form.elements.linkedStudentIds;
    if (!linkedInput || document.getElementById("parent-linker")) return;

    linkedInput.type = "hidden";
    const block = document.createElement("div");
    block.className = "parent-linker role-only";
    block.dataset.role = "parent";
    block.id = "parent-linker";
    block.innerHTML = `
      <div>
        <strong>Parent nazorati uchun o'quvchi biriktirish</strong>
        <p class="helper">ID kiritish o'rniga username yoki email bo'yicha qidiring va tanlang.</p>
      </div>
      <div class="search-inline">
        <input class="input" type="search" placeholder="Username yoki email yozing" data-parent-search-input />
        <button class="btn btn-soft" type="button" data-action="clear-parent-search">Tozalash</button>
      </div>
      <div class="selected-chips" id="parent-linked-students"></div>
      <div class="search-results" id="parent-search-results"></div>
    `;

    const bioField = form.elements.bio && form.elements.bio.closest(".field");
    if (bioField) {
      bioField.insertAdjacentElement("afterend", block);
    } else {
      form.append(block);
    }

    const searchInput = block.querySelector("[data-parent-search-input]");
    const clearButton = block.querySelector('[data-action="clear-parent-search"]');
    if (searchInput) {
      searchInput.addEventListener("input", () => {
        window.clearTimeout(ui.parentSearchTimer);
        ui.parentSearchTimer = window.setTimeout(() => runParentSearch(searchInput.value), 220);
      });
    }
    if (clearButton) {
      clearButton.addEventListener("click", () => {
        if (searchInput) searchInput.value = "";
        ui.parentSearchResults = [];
        renderParentSearchResults();
      });
    }
  }

  function enhanceGroupHelpers() {
    const groupForm = document.querySelector('[data-form="group"]');
    if (!groupForm) return;

    const teacherInput = groupForm.elements.teacherId;
    if (teacherInput && !document.getElementById("teacher-suggestions")) {
      teacherInput.setAttribute("list", "teacher-suggestions");
      const datalist = document.createElement("datalist");
      datalist.id = "teacher-suggestions";
      datalist.innerHTML = (state.pageData.users || [])
        .filter((user) => user.role === "teacher")
        .map((teacher) => `<option value="${escapeAttribute(teacher.id)}">${escapeHtml(teacher.fullName)} · @${escapeHtml(teacher.username || "")}</option>`)
        .join("");
      teacherInput.insertAdjacentElement("afterend", datalist);
    }
  }

  function syncUserFormEnhancements() {
    const form = document.querySelector('[data-form="user"]');
    if (!form) return;

    const role = form.elements.role ? form.elements.role.value : "";
    form.querySelectorAll(".role-only").forEach((item) => {
      item.classList.toggle("is-visible", item.dataset.role === role);
    });

    const linkedIds = parseCsvList(form.elements.linkedStudentIds ? form.elements.linkedStudentIds.value : "");
    ui.parentLinks = linkedIds.map((id) => findStudentById(id)).filter(Boolean);
    renderParentLinkedStudents();
    renderParentSearchResults();
  }

  async function runParentSearch(query) {
    const form = document.querySelector('[data-form="user"]');
    if (!form || form.elements.role.value !== "parent") {
      return;
    }

    const cleanQuery = query.trim();
    if (!cleanQuery) {
      ui.parentSearchResults = [];
      renderParentSearchResults();
      return;
    }

    try {
      const results = await api(`/api/admin/user-search?q=${encodeURIComponent(cleanQuery)}&role=student`);
      const selected = new Set(ui.parentLinks.map((item) => item.id));
      ui.parentSearchResults = (results || []).filter((item) => !selected.has(item.id));
      renderParentSearchResults();
    } catch (error) {
      console.error(error);
      ui.parentSearchResults = [];
      renderParentSearchResults(error.message || "Qidiruvda xatolik yuz berdi.");
    }
  }

  function renderParentLinkedStudents() {
    const container = document.getElementById("parent-linked-students");
    if (!container) return;
    container.innerHTML = ui.parentLinks.length
      ? ui.parentLinks
          .map(
            (student) => `
              <span class="chip">
                ${escapeHtml(student.fullName)} · @${escapeHtml(student.username || "")}
                <button type="button" data-action="parent-remove" data-id="${escapeAttribute(student.id)}">
                  <i class="ph ph-x"></i>
                </button>
              </span>
            `
          )
          .join("")
      : '<span class="helper">Hali o\'quvchi biriktirilmagan.</span>';
  }

  function renderParentSearchResults(message) {
    const container = document.getElementById("parent-search-results");
    if (!container) return;
    if (message) {
      container.innerHTML = `<div class="helper">${escapeHtml(message)}</div>`;
      return;
    }
    container.innerHTML = ui.parentSearchResults.length
      ? ui.parentSearchResults
          .map(
            (student) => `
              <div class="search-result">
                <div>
                  <strong>${escapeHtml(student.fullName)}</strong>
                  <div class="helper">@${escapeHtml(student.username || "")} · ${escapeHtml(student.email || "")}</div>
                </div>
                <button class="btn btn-primary" type="button" data-action="parent-add" data-id="${escapeAttribute(student.id)}">Tanlash</button>
              </div>
            `
          )
          .join("")
      : '<div class="helper">Qidiruv natijalari shu yerda chiqadi.</div>';
  }

  function addParentLink(id) {
    const student = findStudentById(id) || ui.parentSearchResults.find((item) => item.id === id);
    if (!student || ui.parentLinks.some((item) => item.id === id)) {
      return;
    }
    ui.parentLinks.push(student);
    const input = getUserFormHiddenLinkedInput();
    if (input) {
      input.value = ui.parentLinks.map((item) => item.id).join(",");
    }
    ui.parentSearchResults = ui.parentSearchResults.filter((item) => item.id !== id);
    renderParentLinkedStudents();
    renderParentSearchResults();
  }

  function removeParentLink(id) {
    ui.parentLinks = ui.parentLinks.filter((item) => item.id !== id);
    const input = getUserFormHiddenLinkedInput();
    if (input) {
      input.value = ui.parentLinks.map((item) => item.id).join(",");
    }
    renderParentLinkedStudents();
    renderParentSearchResults();
  }

  function getUserFormHiddenLinkedInput() {
    const form = document.querySelector('[data-form="user"]');
    return form && form.elements.linkedStudentIds ? form.elements.linkedStudentIds : null;
  }

  function syncParentHiddenInput(form) {
    if (!form || !form.elements.linkedStudentIds) return;
    form.elements.linkedStudentIds.value = ui.parentLinks.map((item) => item.id).join(",");
  }

  function findStudentById(id) {
    return (state.pageData.users || []).find((user) => user.id === id && user.role === "student") || null;
  }

  function parseCsvList(value) {
    return String(value || "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  }

  function formatRoleLabel(role) {
    return (
      {
        admin: "Boshqaruv",
        teacher: "O'qituvchi",
        "o'qituvchi": "O'qituvchi",
        ustoz: "O'qituvchi",
        student: "O'quvchi",
        "o'quvchi": "O'quvchi",
        parent: "Ota-ona",
        "ota-ona": "Ota-ona"
      }[String(role || "").toLowerCase()] || "Foydalanuvchi"
    );
  }
})();
