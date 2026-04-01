const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const dns = require('dns');
const express = require('express');
const { MongoClient } = require('mongodb');
const { Server } = require('socket.io');

loadEnv(path.join(__dirname, '.env'));

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = process.env.DATA_FILE ? path.resolve(__dirname, process.env.DATA_FILE) : path.join(DATA_DIR, 'app-state.json');
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7;
const MONGODB_URI = process.env.MONGODB_URI || '';
const MONGODB_DIRECT_URI = process.env.MONGODB_DIRECT_URI || process.env.MONGODB_URI_FALLBACK || '';
const MONGODB_DB_NAME = process.env.MONGODB_DB_NAME || 'cliffs';
const MONGO_DNS_TIMEOUT_MS = Number(process.env.MONGODB_DNS_TIMEOUT_MS || 1800);
const MONGO_CONNECT_TIMEOUT_MS = Number(process.env.MONGODB_CONNECT_TIMEOUT_MS || 2500);
const SHOW_DEMO_ACCOUNTS = isTruthy(process.env.SHOW_DEMO_ACCOUNTS);

const DEMO_ACCOUNTS = [
  { role: 'Admin', email: 'admin@cliffs.uz', password: 'Admin123!' },
  { role: 'Teacher', email: 'sarvinoz@cliffs.uz', password: 'Teacher123!' },
  { role: 'Student', email: 'aziz@cliffs.uz', password: 'Student123!' },
  { role: 'Parent', email: 'parent@cliffs.uz', password: 'Parent123!' }
];

const store = createStore(buildSeedState());
const sessions = new Map();
const groupSubscriptions = new Map();
const callParticipants = new Map();
const socketUsers = new Map();

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: true, credentials: true }
});

app.disable('x-powered-by');
app.use(express.json({ limit: '8mb' }));
app.use(express.urlencoded({ extended: true }));
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  req.token = extractToken(req);
  req.user = getUserFromToken(store.getState(), req.token);
  next();
});

app.get('/health', (req, res) => {
  res.json({ ok: true, mode: store.getMode(), now: nowIso() });
});

app.get('/api/bootstrap', (req, res) => {
  const state = store.getState();
  res.json({
    ok: true,
    data: {
      mode: store.getMode(),
      settings: buildPublicSettings(state.settings),
      sessionUser: req.user ? sanitizeUser(req.user, req.user, state) : null,
      featuredTeachers: state.users
        .filter((user) => user.role === 'teacher')
        .map((teacher) => buildTeacherSummary(teacher, state))
        .slice(0, 4),
      featuredGroups: state.groups.map((group) => buildGroupSummary(group, state, req.user)).slice(0, 4),
      stats: buildPlatformStats(state),
      cloudinary: { enabled: isCloudinaryConfigured() },
      webrtc: { configured: isTurnConfigured() },
      demoAccounts: SHOW_DEMO_ACCOUNTS ? DEMO_ACCOUNTS : []
    }
  });
});

app.get('/api/public/teachers', (req, res) => {
  const state = store.getState();
  res.json({
    ok: true,
    data: state.users.filter((user) => user.role === 'teacher').map((teacher) => buildTeacherSummary(teacher, state))
  });
});

app.get('/api/public/teachers/:id', (req, res) => {
  const state = store.getState();
  const teacher = state.users.find((user) => user.id === req.params.id && user.role === 'teacher');
  if (!teacher) {
    return res.status(404).json({ ok: false, message: 'O‘qituvchi topilmadi.' });
  }
  res.json({
    ok: true,
    data: {
      profile: buildTeacherSummary(teacher, state),
      groups: state.groups
        .filter((group) => group.teacherId === teacher.id)
        .map((group) => buildGroupSummary(group, state, req.user))
    }
  });
});

app.get('/api/public/groups', (req, res) => {
  const state = store.getState();
  res.json({
    ok: true,
    data: state.groups.map((group) => buildGroupSummary(group, state, req.user))
  });
});

app.get('/api/public/groups/:id', (req, res) => {
  const state = store.getState();
  const group = state.groups.find((item) => item.id === req.params.id);
  if (!group) {
    return res.status(404).json({ ok: false, message: 'Guruh topilmadi.' });
  }
  res.json({ ok: true, data: buildGroupSummary(group, state, req.user) });
});

app.post('/api/auth/register', async (req, res) => {
  const state = store.getState();
  const fullName = cleanString(req.body.fullName);
  const email = normalizeEmail(req.body.email);
  const phone = cleanString(req.body.phone);
  const password = cleanString(req.body.password);
  const groupId = cleanString(req.body.groupId);

  if (!fullName || !email || !password || !groupId) {
    return res.status(400).json({ ok: false, message: 'Ism, email, parol va guruh majburiy.' });
  }
  if (state.users.some((user) => normalizeEmail(user.email) === email)) {
    return res.status(409).json({ ok: false, message: 'Bu email band.' });
  }
  const group = state.groups.find((item) => item.id === groupId);
  if (!group) {
    return res.status(404).json({ ok: false, message: 'Guruh topilmadi.' });
  }

  const student = {
    id: makeId('usr'),
    role: 'student',
    username: uniqueUsername(store.getState(), buildUsernameCandidates(fullName, email)),
    fullName,
    email,
    phone,
    passwordHash: hashPassword(password),
    avatarUrl: group.coverUrl,
    bio: 'Cliffs platformasida ta‘lim olayotgan faol o‘quvchi.',
    city: 'Qarshi',
    headline: `${group.name} guruhiga qo‘shilgan o‘quvchi`,
    subject: group.subject,
    groupIds: [group.id],
    linkedStudentIds: [],
    progressScore: 74,
    attendanceRate: 88,
    createdAt: nowIso(),
    updatedAt: nowIso()
  };

  await store.mutate((draft) => {
    draft.users.push(student);
    const draftGroup = draft.groups.find((item) => item.id === group.id);
    draftGroup.studentIds = uniqueArray([...(draftGroup.studentIds || []), student.id]);
    syncMemberships(draft);
  });

  res.status(201).json({
    ok: true,
    data: {
      token: createSession(student.id),
      user: sanitizeUser(student, student, store.getState())
    }
  });
});

app.post('/api/auth/login', (req, res) => {
  const state = store.getState();
  const email = normalizeEmail(req.body.email);
  const password = cleanString(req.body.password);
  const user = state.users.find((item) => normalizeEmail(item.email) === email);

  if (!user || !verifyPassword(password, user.passwordHash)) {
    return res.status(401).json({ ok: false, message: 'Login yoki parol noto‘g‘ri.' });
  }

  res.json({
    ok: true,
    data: {
      token: createSession(user.id),
      user: sanitizeUser(user, user, state)
    }
  });
});

app.post('/api/auth/logout', requireAuth, (req, res) => {
  sessions.delete(req.token);
  res.json({ ok: true });
});

app.get('/api/me', requireAuth, (req, res) => {
  res.json({ ok: true, data: sanitizeUser(req.user, req.user, store.getState()) });
});

app.put('/api/profile', requireAuth, async (req, res) => {
  const nextPassword = cleanString(req.body.password);
  await store.mutate((draft) => {
    const user = draft.users.find((item) => item.id === req.user.id);
    Object.assign(
      user,
      compactObject({
        fullName: cleanString(req.body.fullName),
        phone: cleanString(req.body.phone),
        avatarUrl: cleanString(req.body.avatarUrl),
        bio: cleanString(req.body.bio),
        city: cleanString(req.body.city),
        headline: cleanString(req.body.headline)
      })
    );
    if (nextPassword) {
      user.passwordHash = hashPassword(nextPassword);
    }
    user.updatedAt = nowIso();
  });
  const user = store.getState().users.find((item) => item.id === req.user.id);
  res.json({ ok: true, data: sanitizeUser(user, user, store.getState()) });
});

app.get('/api/profile/:id', (req, res) => {
  const state = store.getState();
  const target = state.users.find((user) => user.id === req.params.id);
  if (!target) {
    return res.status(404).json({ ok: false, message: 'Profil topilmadi.' });
  }

  const canView = target.role === 'teacher' || Boolean(req.user);
  if (!canView) {
    return res.status(403).json({ ok: false, message: 'Bu profil uchun tizimga kiring.' });
  }

  res.json({
    ok: true,
    data: {
      profile: sanitizeUser(target, req.user || target, state),
      groups: state.groups
        .filter((group) => group.teacherId === target.id || (group.studentIds || []).includes(target.id))
        .map((group) => buildGroupSummary(group, state, req.user))
    }
  });
});

app.get('/api/dashboard', requireAuth, (req, res) => {
  res.json({ ok: true, data: buildDashboard(req.user, store.getState()) });
});

app.get('/api/groups', (req, res) => {
  const state = store.getState();
  const groups = req.user ? getAccessibleGroups(req.user, state) : state.groups;
  res.json({ ok: true, data: groups.map((group) => buildGroupSummary(group, state, req.user)) });
});

app.get('/api/groups/:id', (req, res) => {
  const state = store.getState();
  const group = state.groups.find((item) => item.id === req.params.id);
  if (!group) {
    return res.status(404).json({ ok: false, message: 'Guruh topilmadi.' });
  }

  const fullAccess = req.user && canAccessGroup(req.user, group, state);
  if (!fullAccess) {
    return res.json({ ok: true, data: { group: buildGroupSummary(group, state, req.user), fullAccess: false } });
  }

  res.json({
    ok: true,
    data: {
      group: buildGroupSummary(group, state, req.user),
      fullAccess: true,
      members: getGroupMembers(group, state).map((user) => sanitizeUser(user, req.user, state)),
      schedules: state.schedules
        .filter((item) => item.groupId === group.id)
        .sort(sortSchedule)
        .map((item) => buildScheduleItem(item, state)),
      lessons: state.lessons
        .filter((item) => item.groupId === group.id)
        .sort((a, b) => new Date(a.date) - new Date(b.date))
        .map((item) => buildLessonSummary(item, state)),
      messages: state.messages.filter((item) => item.groupId === group.id).slice(-40).map((item) => buildMessage(item, state)),
      callAllowed: canJoinRealtime(req.user, group)
    }
  });
});

app.get('/api/schedule', (req, res) => {
  const state = store.getState();
  const groupIds = req.user ? new Set(getAccessibleGroups(req.user, state).map((group) => group.id)) : null;
  res.json({
    ok: true,
    data: state.schedules
      .filter((item) => !groupIds || groupIds.has(item.groupId))
      .sort(sortSchedule)
      .map((item) => buildScheduleItem(item, state))
  });
});

app.get('/api/lessons', (req, res) => {
  const state = store.getState();
  if (!req.user) {
    return res.status(401).json({ ok: false, message: 'Dars materiallari uchun tizimga kiring.' });
  }
  const allowedIds = new Set(getAccessibleGroups(req.user, state).map((group) => group.id));
  res.json({
    ok: true,
    data: state.lessons
      .filter((item) => allowedIds.has(item.groupId))
      .sort((a, b) => new Date(a.date) - new Date(b.date))
      .map((item) => buildLessonSummary(item, state))
  });
});

app.get('/api/lessons/:id', (req, res) => {
  const state = store.getState();
  const lesson = state.lessons.find((item) => item.id === req.params.id);
  if (!lesson) {
    return res.status(404).json({ ok: false, message: 'Dars topilmadi.' });
  }
  const group = state.groups.find((item) => item.id === lesson.groupId);
  if (!req.user || !group || !canAccessGroup(req.user, group, state)) {
    return res.status(403).json({ ok: false, message: 'Bu dars siz uchun yopiq.' });
  }
  res.json({ ok: true, data: buildLessonSummary(lesson, state) });
});

app.get('/api/search', (req, res) => {
  const state = store.getState();
  const query = cleanString(req.query.q).toLowerCase();
  const includePrivate = Boolean(req.user);

  res.json({
    ok: true,
    data: {
      query,
      teachers: state.users
        .filter((user) => user.role === 'teacher' && matchesSearch(query, [user.fullName, user.username, user.subject, user.bio, user.headline, user.email]))
        .map((teacher) => buildTeacherSummary(teacher, state)),
      students: includePrivate
        ? state.users
            .filter((user) => user.role === 'student' && matchesSearch(query, [user.fullName, user.username, user.subject, user.bio, user.email]))
            .map((student) => sanitizeUser(student, req.user, state))
        : [],
      groups: state.groups
        .filter((group) => matchesSearch(query, [group.name, group.code, group.subject, group.description, group.level]))
        .map((group) => buildGroupSummary(group, state, req.user)),
      lessons: includePrivate
        ? state.lessons
            .filter((lesson) => matchesSearch(query, [lesson.title, lesson.summary, lesson.homework]))
            .map((lesson) => buildLessonSummary(lesson, state))
        : []
    }
  });
});

app.get('/api/admin/user-search', requireAdmin, (req, res) => {
  const state = store.getState();
  const query = cleanString(req.query.q).toLowerCase();
  const role = cleanString(req.query.role).toLowerCase();
  const items = state.users
    .filter((user) => !role || user.role === role)
    .filter((user) => matchesSearch(query, [user.fullName, user.username, user.email, user.phone, user.subject, user.headline]))
    .slice(0, 12)
    .map((user) => sanitizeUser(user, req.user, state));
  res.json({ ok: true, data: items });
});

app.post('/api/cloudinary/sign', requireAuth, (req, res) => {
  if (!isCloudinaryConfigured()) {
    return res.status(400).json({ ok: false, message: 'Cloudinary sozlanmagan.' });
  }
  const folder = cleanString(req.body.folder) || 'cliffs';
  const publicId = cleanString(req.body.publicId) || `${req.user.role}-${Date.now()}`;
  const timestamp = Math.floor(Date.now() / 1000);
  const params = { folder, public_id: publicId, timestamp };
  const signature = crypto
    .createHash('sha1')
    .update(
      Object.keys(params)
        .sort()
        .map((key) => `${key}=${params[key]}`)
        .join('&') + process.env.CLOUDINARY_API_SECRET
    )
    .digest('hex');

  res.json({
    ok: true,
    data: {
      cloudName: process.env.CLOUDINARY_CLOUD_NAME,
      apiKey: process.env.CLOUDINARY_API_KEY,
      folder,
      publicId,
      timestamp,
      signature
    }
  });
});

app.get('/api/admin/state', requireAdmin, (req, res) => {
  const state = store.getState();
  res.json({
    ok: true,
    data: {
      settings: buildPublicSettings(state.settings),
      users: state.users.map((user) => sanitizeUser(user, req.user, state)),
      groups: state.groups.map((group) => buildGroupSummary(group, state, req.user)),
      schedules: state.schedules.map((item) => buildScheduleItem(item, state)),
      lessons: state.lessons.map((item) => buildLessonSummary(item, state)),
      demoAccounts: SHOW_DEMO_ACCOUNTS ? DEMO_ACCOUNTS : []
    }
  });
});

app.put('/api/admin/settings', requireAdmin, async (req, res) => {
  await store.mutate((draft) => {
    draft.settings = mergeSettings(draft.settings, req.body || {});
  });
  res.json({ ok: true, data: buildPublicSettings(store.getState().settings) });
});

app.post('/api/admin/users', requireAdmin, async (req, res) => {
  const role = cleanString(req.body.role) || 'student';
  const fullName = cleanString(req.body.fullName);
  const email = normalizeEmail(req.body.email);
  const preferredUsername = cleanString(req.body.username);
  if (!fullName || !email) {
    return res.status(400).json({ ok: false, message: 'Ism va email majburiy.' });
  }
  if (store.getState().users.some((user) => normalizeEmail(user.email) === email)) {
    return res.status(409).json({ ok: false, message: 'Bu email allaqachon mavjud.' });
  }
  if (
    preferredUsername &&
    store.getState().users.some((user) => cleanString(user.username).toLowerCase() === preferredUsername.toLowerCase())
  ) {
    return res.status(409).json({ ok: false, message: 'Bu username allaqachon band.' });
  }

  const user = {
    id: makeId('usr'),
    role,
    username: preferredUsername || uniqueUsername(store.getState(), buildUsernameCandidates(fullName, email)),
    fullName,
    email,
    phone: cleanString(req.body.phone),
    passwordHash: hashPassword(cleanString(req.body.password) || 'Cliffs123!'),
    avatarUrl: cleanString(req.body.avatarUrl),
    bio: cleanString(req.body.bio),
    city: cleanString(req.body.city) || 'Qarshi',
    headline: cleanString(req.body.headline),
    subject: cleanString(req.body.subject),
    groupIds: [],
    linkedStudentIds: ensureArray(req.body.linkedStudentIds),
    progressScore: role === 'student' ? 75 : 0,
    attendanceRate: role === 'student' ? 90 : 0,
    createdAt: nowIso(),
    updatedAt: nowIso()
  };

  await store.mutate((draft) => {
    draft.users.push(user);
    if (role === 'student') {
      setStudentGroups(draft, user.id, ensureArray(req.body.groupIds));
    }
    syncMemberships(draft);
  });

  res.status(201).json({ ok: true, data: sanitizeUser(user, req.user, store.getState()) });
});

app.put('/api/admin/users/:id', requireAdmin, async (req, res) => {
  const target = store.getState().users.find((user) => user.id === req.params.id);
  if (!target) {
    return res.status(404).json({ ok: false, message: 'Foydalanuvchi topilmadi.' });
  }
  const requestedUsername = cleanString(req.body.username);
  if (
    requestedUsername &&
    store
      .getState()
      .users.some((user) => user.id !== req.params.id && cleanString(user.username).toLowerCase() === requestedUsername.toLowerCase())
  ) {
    return res.status(409).json({ ok: false, message: 'Bu username allaqachon band.' });
  }

  await store.mutate((draft) => {
    const user = draft.users.find((item) => item.id === req.params.id);
    Object.assign(
      user,
      compactObject({
        fullName: cleanString(req.body.fullName),
        email: normalizeEmail(req.body.email),
        username: cleanString(req.body.username),
        phone: cleanString(req.body.phone),
        avatarUrl: cleanString(req.body.avatarUrl),
        bio: cleanString(req.body.bio),
        city: cleanString(req.body.city),
        headline: cleanString(req.body.headline),
        subject: cleanString(req.body.subject)
      })
    );
    if (user.role === 'parent') {
      user.linkedStudentIds = ensureArray(req.body.linkedStudentIds);
    }
    if (user.role === 'student') {
      setStudentGroups(draft, user.id, ensureArray(req.body.groupIds));
    }
    if (cleanString(req.body.password)) {
      user.passwordHash = hashPassword(cleanString(req.body.password));
    }
    user.updatedAt = nowIso();
    syncMemberships(draft);
  });

  const user = store.getState().users.find((item) => item.id === req.params.id);
  res.json({ ok: true, data: sanitizeUser(user, req.user, store.getState()) });
});

app.delete('/api/admin/users/:id', requireAdmin, async (req, res) => {
  await store.mutate((draft) => {
    draft.users = draft.users.filter((user) => user.id !== req.params.id);
    draft.groups.forEach((group) => {
      group.studentIds = (group.studentIds || []).filter((id) => id !== req.params.id);
      if (group.teacherId === req.params.id) {
        group.teacherId = '';
      }
    });
    draft.messages = draft.messages.filter((message) => message.authorId !== req.params.id);
    draft.users.forEach((user) => {
      user.linkedStudentIds = (user.linkedStudentIds || []).filter((id) => id !== req.params.id);
    });
    syncMemberships(draft);
  });
  res.json({ ok: true });
});

app.post('/api/admin/groups', requireAdmin, async (req, res) => {
  const payload = normalizeGroupPayload(req.body);
  if (!payload.name || !payload.subject) {
    return res.status(400).json({ ok: false, message: 'Guruh nomi va fan majburiy.' });
  }
  const group = {
    id: makeId('grp'),
    ...payload,
    studentIds: uniqueArray(payload.studentIds || []),
    createdAt: nowIso(),
    updatedAt: nowIso()
  };
  await store.mutate((draft) => {
    draft.groups.push(group);
    syncMemberships(draft);
  });
  res.status(201).json({ ok: true, data: buildGroupSummary(group, store.getState(), req.user) });
});

app.put('/api/admin/groups/:id', requireAdmin, async (req, res) => {
  await store.mutate((draft) => {
    const group = draft.groups.find((item) => item.id === req.params.id);
    if (!group) {
      throw new AppError(404, 'Guruh topilmadi.');
    }
    Object.assign(group, normalizeGroupPayload(req.body), { updatedAt: nowIso() });
    syncMemberships(draft);
  }).catch((error) => handleAppError(res, error));
  if (res.headersSent) {
    return;
  }
  const group = store.getState().groups.find((item) => item.id === req.params.id);
  res.json({ ok: true, data: buildGroupSummary(group, store.getState(), req.user) });
});

app.delete('/api/admin/groups/:id', requireAdmin, async (req, res) => {
  await store.mutate((draft) => {
    draft.groups = draft.groups.filter((group) => group.id !== req.params.id);
    draft.schedules = draft.schedules.filter((item) => item.groupId !== req.params.id);
    draft.lessons = draft.lessons.filter((item) => item.groupId !== req.params.id);
    draft.messages = draft.messages.filter((item) => item.groupId !== req.params.id);
    syncMemberships(draft);
  });
  res.json({ ok: true });
});

app.post('/api/admin/schedules', requireAdmin, async (req, res) => {
  const payload = normalizeSchedulePayload(req.body);
  if (!payload.groupId || !payload.day || !payload.startTime || !payload.endTime) {
    return res.status(400).json({ ok: false, message: 'Jadval maydonlari to‘liq emas.' });
  }
  const item = { id: makeId('sch'), ...payload, createdAt: nowIso(), updatedAt: nowIso() };
  await store.mutate((draft) => {
    draft.schedules.push(item);
  });
  res.status(201).json({ ok: true, data: buildScheduleItem(item, store.getState()) });
});

app.put('/api/admin/schedules/:id', requireAdmin, async (req, res) => {
  await store.mutate((draft) => {
    const item = draft.schedules.find((entry) => entry.id === req.params.id);
    if (!item) {
      throw new AppError(404, 'Jadval topilmadi.');
    }
    Object.assign(item, normalizeSchedulePayload(req.body), { updatedAt: nowIso() });
  }).catch((error) => handleAppError(res, error));
  if (res.headersSent) {
    return;
  }
  const item = store.getState().schedules.find((entry) => entry.id === req.params.id);
  res.json({ ok: true, data: buildScheduleItem(item, store.getState()) });
});

app.delete('/api/admin/schedules/:id', requireAdmin, async (req, res) => {
  await store.mutate((draft) => {
    draft.schedules = draft.schedules.filter((item) => item.id !== req.params.id);
  });
  res.json({ ok: true });
});

app.post('/api/admin/lessons', requireAdmin, async (req, res) => {
  const payload = normalizeLessonPayload(req.body);
  if (!payload.groupId || !payload.title || !payload.date) {
    return res.status(400).json({ ok: false, message: 'Dars uchun asosiy maydonlar majburiy.' });
  }
  const item = { id: makeId('les'), ...payload, createdAt: nowIso(), updatedAt: nowIso() };
  await store.mutate((draft) => {
    draft.lessons.push(item);
  });
  res.status(201).json({ ok: true, data: buildLessonSummary(item, store.getState()) });
});

app.put('/api/admin/lessons/:id', requireAdmin, async (req, res) => {
  await store.mutate((draft) => {
    const item = draft.lessons.find((entry) => entry.id === req.params.id);
    if (!item) {
      throw new AppError(404, 'Dars topilmadi.');
    }
    Object.assign(item, normalizeLessonPayload(req.body), { updatedAt: nowIso() });
  }).catch((error) => handleAppError(res, error));
  if (res.headersSent) {
    return;
  }
  const item = store.getState().lessons.find((entry) => entry.id === req.params.id);
  res.json({ ok: true, data: buildLessonSummary(item, store.getState()) });
});

app.delete('/api/admin/lessons/:id', requireAdmin, async (req, res) => {
  await store.mutate((draft) => {
    draft.lessons = draft.lessons.filter((item) => item.id !== req.params.id);
  });
  res.json({ ok: true });
});

app.get('/favicon.svg', (req, res) => {
  res.type('image/svg+xml').send(buildFavicon());
});

app.use('/public', express.static(PUBLIC_DIR));
app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }));
app.get('/', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.use((err, req, res, next) => {
  console.error('[cliffs] Unhandled error:', err);
  if (res.headersSent) {
    return next(err);
  }
  res.status(err.statusCode || 500).json({ ok: false, message: err.message || 'Server xatosi yuz berdi.' });
});

io.use((socket, next) => {
  const token = socket.handshake.auth && socket.handshake.auth.token;
  const user = getUserFromToken(store.getState(), token);
  if (!user) {
    return next(new Error('AUTH_REQUIRED'));
  }
  socket.user = user;
  next();
});

io.on('connection', (socket) => {
  const user = socket.user;
  addSocketUser(user.id, socket.id);

  socket.on('group:subscribe', (payload, callback = () => undefined) => {
    try {
      const state = store.getState();
      const group = state.groups.find((item) => item.id === payload.groupId);
      if (!group || !canAccessGroup(user, group, state)) {
        return callback({ ok: false, message: 'Guruhga kirish taqiqlangan.' });
      }
      socket.join(`group:${group.id}`);
      addPresence(groupSubscriptions, group.id, user.id);
      emitPresence(group.id, 'group:presence', groupSubscriptions);
      callback({
        ok: true,
        onlineUsers: getPresenceUsers(groupSubscriptions, group.id, state),
        callParticipants: getPresenceUsers(callParticipants, group.id, state),
        messages: state.messages.filter((item) => item.groupId === group.id).slice(-40).map((item) => buildMessage(item, state))
      });
    } catch (error) {
      callback({ ok: false, message: 'Guruhga ulanishda xatolik.' });
    }
  });

  socket.on('message:send', async (payload, callback = () => undefined) => {
    const state = store.getState();
    const group = state.groups.find((item) => item.id === payload.groupId);
    const text = cleanString(payload.text);
    if (!group || !canAccessGroup(user, group, state) || !text) {
      return callback({ ok: false, message: 'Xabar yuborib bo‘lmadi.' });
    }

    const message = {
      id: makeId('msg'),
      groupId: group.id,
      authorId: user.id,
      text,
      createdAt: nowIso()
    };
    await store.mutate((draft) => {
      draft.messages.push(message);
    });

    io.to(`group:${group.id}`).emit('message:new', {
      groupId: group.id,
      message: buildMessage(message, store.getState())
    });
    callback({ ok: true });
  });

  socket.on('call:join', (payload, callback = () => undefined) => {
    const state = store.getState();
    const group = state.groups.find((item) => item.id === payload.groupId);
    if (!group || !canAccessGroup(user, group, state) || !canJoinRealtime(user, group)) {
      return callback({ ok: false, message: 'Video dars uchun ruxsat yetarli emas.' });
    }
    socket.join(`call:${group.id}`);
    addPresence(callParticipants, group.id, user.id);
    emitPresence(group.id, 'call:participants', callParticipants);
    callback({
      ok: true,
      participants: getPresenceUsers(callParticipants, group.id, state),
      iceServers: buildIceServers(user.id)
    });
  });

  socket.on('call:leave', (payload) => {
    if (!payload || !payload.groupId) {
      return;
    }
    socket.leave(`call:${payload.groupId}`);
    removePresence(callParticipants, payload.groupId, user.id);
    emitPresence(payload.groupId, 'call:participants', callParticipants);
  });

  socket.on('webrtc:signal', (payload) => {
    const state = store.getState();
    const group = state.groups.find((item) => item.id === payload.groupId);
    if (!group || !canAccessGroup(user, group, state) || !canJoinRealtime(user, group)) {
      return;
    }
    const targetSockets = socketUsers.get(payload.targetUserId);
    if (!targetSockets) {
      return;
    }
    for (const socketId of targetSockets) {
      io.to(socketId).emit('webrtc:signal', {
        groupId: group.id,
        fromUserId: user.id,
        signal: payload.signal
      });
    }
  });

  socket.on('disconnect', () => {
    removeSocketUser(user.id, socket.id);
    const state = store.getState();
    for (const groupId of Array.from(groupSubscriptions.keys())) {
      removePresence(groupSubscriptions, groupId, user.id);
      emitPresence(groupId, 'group:presence', groupSubscriptions, state);
    }
    for (const groupId of Array.from(callParticipants.keys())) {
      removePresence(callParticipants, groupId, user.id);
      emitPresence(groupId, 'call:participants', callParticipants, state);
    }
  });
});

start().catch((error) => {
  console.error('[cliffs] Startup failed:', error);
  process.exit(1);
});

async function start() {
  await store.init();
  const activePort = await listenWithFallback(PORT);
  console.log(`[cliffs] Server running at http://localhost:${activePort}`);
  console.log(`[cliffs] Storage mode: ${store.getMode()}`);
}

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) {
    return;
  }
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const separator = trimmed.indexOf('=');
    if (separator === -1) {
      continue;
    }
    const key = trimmed.slice(0, separator).trim();
    const value = stripEnvQuotes(trimmed.slice(separator + 1).trim());
    if (key && !Object.prototype.hasOwnProperty.call(process.env, key)) {
      process.env[key] = value;
    }
  }
}

function stripEnvQuotes(value) {
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1);
  }
  return value;
}

function isTruthy(value) {
  return /^(1|true|yes|on)$/i.test(cleanString(String(value || '')));
}

async function listenWithFallback(preferredPort, attempts = 10) {
  let port = Number(preferredPort) || 3000;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await tryListen(port);
    } catch (error) {
      if (error && error.code === 'EADDRINUSE') {
        console.warn(`[cliffs] Port ${port} band, ${port + 1} port sinab ko‘rilmoqda.`);
        port += 1;
        continue;
      }
      throw error;
    }
  }
  throw new Error(`Bo‘sh port topilmadi. Boshlang‘ich port: ${preferredPort}`);
}

function tryListen(port) {
  return new Promise((resolve, reject) => {
    const onError = (error) => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve(port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port);
  });
}

function nowIso() {
  return new Date().toISOString();
}

function makeId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
}

function cleanString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeEmail(value) {
  return cleanString(value).toLowerCase();
}

function slugifyUsername(value) {
  return cleanString(String(value || ''))
    .normalize('NFKD')
    .replace(/[^\w\s.-]/g, '')
    .replace(/\s+/g, '.')
    .replace(/_+/g, '.')
    .replace(/\.+/g, '.')
    .replace(/^[.-]+|[.-]+$/g, '')
    .toLowerCase();
}

function buildUsernameCandidates(fullName, email) {
  const emailName = normalizeEmail(email).split('@')[0];
  const nameSlug = slugifyUsername(fullName);
  return [emailName, nameSlug, `${nameSlug}.cliffs`, `student.${emailName}`].filter(Boolean);
}

function uniqueUsername(state, candidates) {
  const existing = new Set((state.users || []).map((user) => cleanString(user.username).toLowerCase()).filter(Boolean));
  const baseCandidates = (candidates || []).map((item) => slugifyUsername(item)).filter(Boolean);
  if (!baseCandidates.length) {
    baseCandidates.push(`user.${Date.now()}`);
  }
  for (const candidate of baseCandidates) {
    if (!existing.has(candidate)) {
      return candidate;
    }
  }
  let seed = 2;
  const root = baseCandidates[0];
  while (existing.has(`${root}.${seed}`)) {
    seed += 1;
  }
  return `${root}.${seed}`;
}

function normalizeState(state) {
  state.meta = state.meta || { createdAt: nowIso(), updatedAt: nowIso(), version: 1 };
  state.settings = normalizeSettings(state.settings);
  state.users = state.users || [];
  state.groups = state.groups || [];
  state.schedules = state.schedules || [];
  state.lessons = state.lessons || [];
  state.messages = state.messages || [];
  ensureUsernames(state);
  syncMemberships(state);
  return state;
}

function ensureUsernames(state) {
  for (const user of state.users || []) {
    if (!cleanString(user.username)) {
      user.username = uniqueUsername(state, buildUsernameCandidates(user.fullName, user.email));
    } else {
      user.username = slugifyUsername(user.username);
    }
  }
}

function getDefaultThemeModes() {
  return {
    light: {
      primary: '#16c4b7',
      secondary: '#07111f',
      accent: '#ff8c42',
      background: '#f6f8fb',
      surface: '#ffffff',
      navbar: '#081421',
      text: '#0f172a',
      muted: '#64748b',
      ring: '#38bdf8',
      footer: '#020913'
    },
    dark: {
      primary: '#41dfd3',
      secondary: '#eef6ff',
      accent: '#ffb666',
      background: '#07111b',
      surface: '#0f1a2b',
      navbar: '#040b15',
      text: '#ecf3ff',
      muted: '#93a4bd',
      ring: '#7dd3fc',
      footer: '#02060c'
    }
  };
}

function normalizeThemePalette(palette, fallback) {
  return {
    ...fallback,
    ...(palette || {})
  };
}

function normalizeSettings(settings) {
  const themeDefaults = getDefaultThemeModes();
  const source = settings || {};
  const defaultThemeMode = ['light', 'dark'].includes(cleanString(source.defaultThemeMode).toLowerCase())
    ? cleanString(source.defaultThemeMode).toLowerCase()
    : 'light';
  const lightTheme = normalizeThemePalette((source.themeModes && source.themeModes.light) || source.theme, themeDefaults.light);
  const darkTheme = normalizeThemePalette(source.themeModes && source.themeModes.dark, themeDefaults.dark);

  return {
    ...source,
    brand: {
      name: 'Cliffs',
      logoUrl: '',
      faviconUrl: '',
      tagline: 'Qarshidagi premium ta’lim markazi',
      ...(source.brand || {})
    },
    theme: lightTheme,
    themeModes: {
      light: lightTheme,
      dark: darkTheme
    },
    defaultThemeMode
  };
}

function compactObject(object) {
  return Object.fromEntries(Object.entries(object).filter((entry) => entry[1]));
}

function ensureDirectory(directoryPath) {
  fs.mkdirSync(directoryPath, { recursive: true });
}

function readJsonFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  const raw = fs.readFileSync(filePath, 'utf8').trim();
  return raw ? JSON.parse(raw) : null;
}

function writeJsonFile(filePath, value) {
  ensureDirectory(path.dirname(filePath));
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8');
}

function sanitizeMongoUri(uri) {
  return cleanString(uri).replace(/\/\/([^:]+):([^@]+)@/, '//$1:***@');
}

function withTimeout(promise, timeoutMs, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error(`${label} timeout after ${timeoutMs}ms`)), timeoutMs);
    })
  ]);
}

function extractMongoSrvLookup(uri) {
  const value = cleanString(uri);
  if (!/^mongodb\+srv:\/\//i.test(value)) {
    return '';
  }
  const host = value.replace(/^mongodb\+srv:\/\/(?:[^@]+@)?/i, '').split(/[/?]/)[0];
  return host ? `_mongodb._tcp.${host}` : '';
}

async function verifyMongoUri(mongoUri) {
  const lookupName = extractMongoSrvLookup(mongoUri);
  if (!lookupName) {
    return;
  }
  await withTimeout(dns.promises.resolveSrv(lookupName), MONGO_DNS_TIMEOUT_MS, lookupName);
}

function ensureArray(value) {
  if (Array.isArray(value)) {
    return value.map((item) => cleanString(String(item))).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((item) => cleanString(item))
      .filter(Boolean);
  }
  return [];
}

function uniqueArray(items) {
  return [...new Set((items || []).filter(Boolean))];
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !password) {
    return false;
  }
  const [salt, hashed] = storedHash.split(':');
  if (!salt || !hashed) {
    return false;
  }
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(derived, 'hex'), Buffer.from(hashed, 'hex'));
}

function buildSeedState() {
  const now = nowIso();
  const defaultHeroVideo =
    'https://assets.mixkit.co/videos/preview/mixkit-students-working-in-a-modern-school-library-43552-large.mp4';
  const defaultPoster =
    'https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=1600&q=80';

  const settings = {
    brand: {
      name: 'Cliffs',
      logoUrl: '',
      faviconUrl: '',
      tagline: "Qarshidagi zamonaviy o'quv markazi"
    },
    theme: getDefaultThemeModes().light,
    themeModes: getDefaultThemeModes(),
    defaultThemeMode: 'light',
    hero: {
      title: "Cliffs bilan Qarshida zamonaviy ta'lim muhitiga qo'shiling",
      subtitle:
        "Ingliz tili, matematika va boshqa yo'nalishlarda oflayn hamda onlayn darslar, guruh yozishmalari, ota-ona kuzatuvi va videodarslar bir joyda.",
      primaryCta: 'Guruh tanlash',
      secondaryCta: "O'qituvchilarni ko'rish",
      videoUrl: defaultHeroVideo,
      posterUrl: defaultPoster,
      stats: [
        { value: '4+', label: "Asosiy yo'nalish" },
        { value: '12+', label: 'Aktiv guruh' },
        { value: '95%', label: 'Davomat va nazorat' }
      ]
    },
    contact: {
      phone: '+998 90 123 45 67',
      telegram: '@cliffs_qarshi',
      email: 'info@cliffs.uz',
      address: "Qarshi shahri, Nasaf ko'chasi, 17-uy"
    },
    about: {
      story:
        "Cliffs o'quv markazi zamonaviy pedagogika, kuchli mentorlik va real natijaga yo'naltirilgan dasturlar orqali o'quvchilar, ustozlar va ota-onalarni yagona platformada birlashtiradi.",
      mission: "Har bir guruhni o'lchab boshqarish, har bir o'quvchini kuzatish va har bir darsni premium tajribaga aylantirish."

    },
    features: [
      'Guruhga mos chat va video-dars xonasi',
      'Admin tomonidan rang, logo, kontent va media boshqaruvi',
      'Ota-ona uchun farzand monitoring paneli',
      'Moslashuvchan mobil dizayn va premium landing'
    ],
    testimonials: [
      {
        name: 'Zarnigor opa',
        role: 'Ota-ona',
        quote: 'Farzandim jadvali, davomati va guruh faoliyatini bir joydan ko‘rishimiz juda qulay bo‘ldi.'
      },
      {
        name: 'Azizbek',
        role: 'Student',
        quote: 'Chat, dars materiallari va videoqo‘ng‘iroqlar bitta tizimda bo‘lgani uchun guruhimiz juda tartibli.'
      },
      {
        name: 'Sarvinoz ustoz',
        role: 'Teacher',
        quote: 'Onlayn dars paytida faqat o‘z guruhim qatnashadi, bu esa platformani ancha professional qilgan.'
      }
    ],
    faq: [
      {
        question: 'Kimlar video darsga kira oladi?',
        answer: 'Faqat tanlangan guruhning o‘qituvchisi, o‘quvchilari va admin.'
      },
      {
        question: 'Ota-ona nimalarni ko‘ra oladi?',
        answer: 'Farzandining jadvali, davomati, progressi va bog‘langan guruhlari haqidagi ma‘lumotlarni.'
      },
      {
        question: 'Barcha media qayerga yuklanadi?',
        answer: 'Cloudinary API sozlangandan so‘ng rasm va videolar to‘g‘ridan-to‘g‘ri bulutga yuklanadi.'
      }
    ],
    gallery: [
      'https://images.unsplash.com/photo-1497633762265-9d179a990aa6?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=1200&q=80'
    ],
    updatedAt: now
  };

  const users = [
    {
      id: 'usr_admin',
      role: 'admin',
      fullName: 'Cliffs Administrator',
      email: 'admin@cliffs.uz',
      phone: '+998 90 000 00 00',
      passwordHash: hashPassword('Admin123!'),
      avatarUrl: 'https://images.unsplash.com/photo-1545239351-1141bd82e8a6?auto=format&fit=crop&w=400&q=80',
      bio: 'Platforma, branding va guruh boshqaruvi uchun mas‘ul administrator.',
      city: 'Qarshi',
      headline: 'Barcha sahifalar va o‘quv oqimlari nazorati',
      subject: 'Management',
      groupIds: [],
      linkedStudentIds: [],
      progressScore: 0,
      attendanceRate: 0,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'usr_teacher_sarvinoz',
      role: 'teacher',
      fullName: 'Sarvinoz Xudoynazarova',
      email: 'sarvinoz@cliffs.uz',
      phone: '+998 90 111 11 11',
      passwordHash: hashPassword('Teacher123!'),
      avatarUrl: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&w=400&q=80',
      bio: 'IELTS va General English bo‘yicha 8 yillik tajribaga ega ustoz.',
      city: 'Qarshi',
      headline: 'IELTS mentor va speaking coach',
      subject: 'English',
      groupIds: [],
      linkedStudentIds: [],
      progressScore: 0,
      attendanceRate: 0,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'usr_teacher_behruz',
      role: 'teacher',
      fullName: 'Behruz Rahmatov',
      email: 'behruz@cliffs.uz',
      phone: '+998 90 222 22 22',
      passwordHash: hashPassword('Teacher123!'),
      avatarUrl: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=400&q=80',
      bio: 'Matematika va abituriyent tayyorlov bo‘yicha tizimli metodika muallifi.',
      city: 'Qarshi',
      headline: 'Matematika va SAT foundation mentor',
      subject: 'Mathematics',
      groupIds: [],
      linkedStudentIds: [],
      progressScore: 0,
      attendanceRate: 0,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'usr_teacher_nilufar',
      role: 'teacher',
      fullName: 'Nilufar Yunusova',
      email: 'nilufar@cliffs.uz',
      phone: '+998 90 333 33 33',
      passwordHash: hashPassword('Teacher123!'),
      avatarUrl: 'https://images.unsplash.com/photo-1488426862026-3ee34a7d66df?auto=format&fit=crop&w=400&q=80',
      bio: 'TOPIK va koreys tili grammatikasi bo‘yicha intensiv kurslar olib boradi.',
      city: 'Qarshi',
      headline: 'Koreys tili va TOPIK mentor',
      subject: 'Korean',
      groupIds: [],
      linkedStudentIds: [],
      progressScore: 0,
      attendanceRate: 0,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'usr_student_aziz',
      role: 'student',
      fullName: 'Azizbek Qodirov',
      email: 'aziz@cliffs.uz',
      phone: '+998 90 444 44 44',
      passwordHash: hashPassword('Student123!'),
      avatarUrl: 'https://images.unsplash.com/photo-1504593811423-6dd665756598?auto=format&fit=crop&w=400&q=80',
      bio: 'IELTS 7+ maqsad qilgan, speaking va writing ustida ishlayotgan o‘quvchi.',
      city: 'Qarshi',
      headline: 'Target IELTS 7.0',
      subject: 'English',
      groupIds: ['grp_ielts'],
      linkedStudentIds: [],
      progressScore: 81,
      attendanceRate: 93,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'usr_student_mahliyo',
      role: 'student',
      fullName: 'Mahliyo Ruzieva',
      email: 'mahliyo@cliffs.uz',
      phone: '+998 90 555 55 55',
      passwordHash: hashPassword('Student123!'),
      avatarUrl: 'https://images.unsplash.com/photo-1544717305-2782549b5136?auto=format&fit=crop&w=400&q=80',
      bio: 'Milliy sertifikat va oliygoh imtihonlari uchun matematika tayyorlovida.',
      city: 'Qarshi',
      headline: 'Matematika master group a‘zosi',
      subject: 'Mathematics',
      groupIds: ['grp_math'],
      linkedStudentIds: [],
      progressScore: 77,
      attendanceRate: 89,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'usr_student_dilnoza',
      role: 'student',
      fullName: 'Dilnoza Egamberdieva',
      email: 'dilnoza@cliffs.uz',
      phone: '+998 90 666 66 66',
      passwordHash: hashPassword('Student123!'),
      avatarUrl: 'https://images.unsplash.com/photo-1546961329-78bef0414d7c?auto=format&fit=crop&w=400&q=80',
      bio: 'Koreys tilini noldan o‘rganayotgan, TOPIK target bilan shug‘ullanayotgan o‘quvchi.',
      city: 'Qarshi',
      headline: 'TOPIK boshlang‘ich bosqich',
      subject: 'Korean',
      groupIds: ['grp_korean'],
      linkedStudentIds: [],
      progressScore: 69,
      attendanceRate: 91,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'usr_parent',
      role: 'parent',
      fullName: 'Nargiza Qodirova',
      email: 'parent@cliffs.uz',
      phone: '+998 90 777 77 77',
      passwordHash: hashPassword('Parent123!'),
      avatarUrl: 'https://images.unsplash.com/photo-1544005316-04ce1d2d9d2d?auto=format&fit=crop&w=400&q=80',
      bio: 'Farzandining dars jarayoni va davomati bo‘yicha monitoring yurituvchi ota-ona.',
      city: 'Qarshi',
      headline: 'Azizbekning ota-onasi',
      subject: 'Monitoring',
      groupIds: [],
      linkedStudentIds: ['usr_student_aziz'],
      progressScore: 0,
      attendanceRate: 0,
      createdAt: now,
      updatedAt: now
    }
  ];

  const groups = [
    {
      id: 'grp_ielts',
      name: 'IELTS Pro 7+',
      code: 'ENG-IELTS-01',
      subject: 'English',
      level: 'Upper-Intermediate',
      teacherId: 'usr_teacher_sarvinoz',
      description: 'Speaking, writing va mock-exam markazlashgan premium IELTS guruh.',
      capacity: 18,
      studentIds: ['usr_student_aziz'],
      coverUrl: 'https://images.unsplash.com/photo-1513258496099-48168024aec0?auto=format&fit=crop&w=1200&q=80',
      tags: ['IELTS', 'Speaking club', 'Online+Offline'],
      mode: 'Hybrid',
      roomName: 'cliffs-ielts-pro',
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'grp_math',
      name: 'Math Master',
      code: 'MATH-ABT-02',
      subject: 'Mathematics',
      level: 'Advanced',
      teacherId: 'usr_teacher_behruz',
      description: 'Milliy sertifikat, abituriyent va olimpiada elementlari bilan kuchaytirilgan guruh.',
      capacity: 20,
      studentIds: ['usr_student_mahliyo'],
      coverUrl: 'https://images.unsplash.com/photo-1509062522246-3755977927d7?auto=format&fit=crop&w=1200&q=80',
      tags: ['Abituriyent', 'Sertifikat', 'Problem solving'],
      mode: 'Offline+Online',
      roomName: 'cliffs-math-master',
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'grp_korean',
      name: 'Korean Start',
      code: 'KOR-TOPIK-03',
      subject: 'Korean',
      level: 'Beginner',
      teacherId: 'usr_teacher_nilufar',
      description: 'Hangul, grammatika va nutq ko‘nikmalarini tez rivojlantirishga qaratilgan guruh.',
      capacity: 16,
      studentIds: ['usr_student_dilnoza'],
      coverUrl: 'https://images.unsplash.com/photo-1523050854058-8df90110c9f1?auto=format&fit=crop&w=1200&q=80',
      tags: ['TOPIK', 'Starter', 'Conversation'],
      mode: 'Online',
      roomName: 'cliffs-korean-start',
      createdAt: now,
      updatedAt: now
    }
  ];

  const schedules = [
    {
      id: 'sch_ielts_1',
      groupId: 'grp_ielts',
      day: 'Dushanba',
      startTime: '18:30',
      endTime: '20:00',
      mode: 'Online',
      classroom: 'Zoom Room A',
      title: 'Speaking & Writing Intensive',
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'sch_ielts_2',
      groupId: 'grp_ielts',
      day: 'Payshanba',
      startTime: '18:30',
      endTime: '20:00',
      mode: 'Offline',
      classroom: 'Room 201',
      title: 'Mock Exam Workshop',
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'sch_math_1',
      groupId: 'grp_math',
      day: 'Seshanba',
      startTime: '17:00',
      endTime: '18:30',
      mode: 'Offline',
      classroom: 'Room 104',
      title: 'Advanced Algebra',
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'sch_math_2',
      groupId: 'grp_math',
      day: 'Juma',
      startTime: '17:00',
      endTime: '18:30',
      mode: 'Online',
      classroom: 'Virtual Board',
      title: 'Test Analysis',
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'sch_korean_1',
      groupId: 'grp_korean',
      day: 'Chorshanba',
      startTime: '19:00',
      endTime: '20:20',
      mode: 'Online',
      classroom: 'Video Room C',
      title: 'Grammar & Conversation',
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'sch_korean_2',
      groupId: 'grp_korean',
      day: 'Shanba',
      startTime: '11:00',
      endTime: '12:20',
      mode: 'Online',
      classroom: 'Video Room C',
      title: 'Listening Practice',
      createdAt: now,
      updatedAt: now
    }
  ];

  const lessons = [
    {
      id: 'les_ielts_1',
      groupId: 'grp_ielts',
      teacherId: 'usr_teacher_sarvinoz',
      title: 'Task 2 Essay Structure',
      summary: 'Band descriptor asosida kirish, body va conclusion yozish sxemasi.',
      date: new Date(Date.now() + 1000 * 60 * 60 * 24 * 2).toISOString(),
      resourceUrl: 'https://ieltsliz.com/ielts-writing-task-2/',
      homework: 'Advantages/Disadvantages mavzusida 260+ so‘zlik essay yozing.',
      status: 'Upcoming',
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'les_math_1',
      groupId: 'grp_math',
      teacherId: 'usr_teacher_behruz',
      title: 'Logarifm masalalari',
      summary: 'Logarifmik tenglamalar va ifodalarni soddalashtirish usullari.',
      date: new Date(Date.now() + 1000 * 60 * 60 * 24).toISOString(),
      resourceUrl: 'https://www.khanacademy.org/math/algebra2/exponential-and-logarithmic-functions',
      homework: '18 ta aralash misol va 1 ta mini test.',
      status: 'Upcoming',
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'les_korean_1',
      groupId: 'grp_korean',
      teacherId: 'usr_teacher_nilufar',
      title: 'Hangul review & self introduction',
      summary: 'O‘zingizni koreys tilida tanishtirish va oddiy gap tuzish.',
      date: new Date(Date.now() + 1000 * 60 * 60 * 24 * 3).toISOString(),
      resourceUrl: 'https://www.howtostudykorean.com/',
      homework: 'O‘zingiz haqingizda 8 gaplik audio yozib yuboring.',
      status: 'Upcoming',
      createdAt: now,
      updatedAt: now
    }
  ];

  const messages = [
    {
      id: 'msg_1',
      groupId: 'grp_ielts',
      authorId: 'usr_teacher_sarvinoz',
      text: 'Bugun speaking mock uchun kamera va mikrofonni tekshirib kelinglar.',
      createdAt: new Date(Date.now() - 1000 * 60 * 60 * 8).toISOString()
    },
    {
      id: 'msg_2',
      groupId: 'grp_ielts',
      authorId: 'usr_student_aziz',
      text: 'Task 2 template faylini ham yuborib qo‘ysangiz, ustoz.',
      createdAt: new Date(Date.now() - 1000 * 60 * 60 * 7.5).toISOString()
    },
    {
      id: 'msg_3',
      groupId: 'grp_math',
      authorId: 'usr_teacher_behruz',
      text: 'Juma kuni online tahlil darsida kechagi testni ko‘rib chiqamiz.',
      createdAt: new Date(Date.now() - 1000 * 60 * 60 * 9).toISOString()
    }
  ];

  const state = {
    meta: {
      seededAt: now,
      updatedAt: now,
      version: 1
    },
    settings,
    users,
    groups,
    schedules,
    lessons,
    messages
  };

  return normalizeState(state);
}

function createStore(initialState) {
  let state = structuredClone(initialState);
  let mode = 'starter';
  let client = null;
  let collection = null;
  let filePath = DATA_FILE;
  let queue = Promise.resolve();

  return {
    async init() {
      ensureDirectory(path.dirname(filePath));
      const mongoCandidates = [MONGODB_URI, MONGODB_DIRECT_URI].filter(Boolean);
      for (const mongoUri of mongoCandidates) {
        try {
          await verifyMongoUri(mongoUri);
          client = new MongoClient(mongoUri, {
            serverSelectionTimeoutMS: MONGO_CONNECT_TIMEOUT_MS,
            connectTimeoutMS: MONGO_CONNECT_TIMEOUT_MS,
            socketTimeoutMS: MONGO_CONNECT_TIMEOUT_MS
          });
          await client.connect();
          collection = client.db(MONGODB_DB_NAME).collection('app_state');
          const existing = await collection.findOne({ _id: 'main' });
          if (existing) {
            state = normalizeState({ ...existing });
          } else {
            state = normalizeState({ _id: 'main', ...structuredClone(initialState) });
            await collection.replaceOne({ _id: 'main' }, state, { upsert: true });
          }
          mode = 'mongo';
          return;
        } catch (error) {
          console.warn(`[cliffs] MongoDB ulanib bo‘lmadi (${sanitizeMongoUri(mongoUri)}): ${error.message}`);
          if (client) {
            try {
              await client.close();
            } catch (closeError) {
              console.warn('[cliffs] Mongo client yopilmadi:', closeError.message);
            }
          }
          client = null;
          collection = null;
        }
      }

      try {
        const existing = readJsonFile(filePath);
        if (existing) {
          state = normalizeState(existing);
        } else {
          state = normalizeState({ ...structuredClone(initialState), meta: { ...structuredClone(initialState.meta), storage: 'file' } });
          writeJsonFile(filePath, state);
        }
        mode = 'file';
      } catch (fileError) {
        console.warn('[cliffs] File storage ham ishga tushmadi, starter holat ishlatiladi:', fileError.message);
        state = structuredClone(initialState);
        mode = 'starter';
      }
    },
    getMode() {
      return mode;
    },
    getState() {
      return state;
    },
    async mutate(mutator) {
      let result;
      const run = async () => {
        result = await mutator(state);
        normalizeState(state);
        if (state.meta) {
          state.meta.updatedAt = nowIso();
        }
        if (collection) {
          await collection.replaceOne({ _id: 'main' }, state, { upsert: true });
        } else if (mode === 'file') {
          writeJsonFile(filePath, state);
        }
      };
      queue = queue.then(run, run);
      await queue;
      return result;
    }
  };
}

function buildPlatformStats(state) {
  return {
    teachers: state.users.filter((user) => user.role === 'teacher').length,
    students: state.users.filter((user) => user.role === 'student').length,
    parents: state.users.filter((user) => user.role === 'parent').length,
    groups: state.groups.length,
    lessons: state.lessons.length
  };
}

function buildPublicSettings(settings) {
  return {
    brand: settings.brand,
    theme: settings.theme,
    themeModes: settings.themeModes,
    defaultThemeMode: settings.defaultThemeMode,
    hero: settings.hero,
    contact: settings.contact,
    about: settings.about,
    features: settings.features,
    testimonials: settings.testimonials,
    faq: settings.faq,
    gallery: settings.gallery,
    updatedAt: settings.updatedAt
  };
}

function buildTeacherSummary(user, state) {
  const groups = state.groups.filter((group) => group.teacherId === user.id);
  const studentCount = groups.reduce((sum, group) => sum + (group.studentIds || []).length, 0);
  return {
    ...sanitizeUser(user, user, state),
    groupCount: groups.length,
    studentCount,
    groups: groups.map((group) => ({ id: group.id, name: group.name, code: group.code }))
  };
}

function buildGroupSummary(group, state, viewer) {
  const teacher = state.users.find((user) => user.id === group.teacherId);
  return {
    id: group.id,
    name: group.name,
    code: group.code,
    subject: group.subject,
    level: group.level,
    description: group.description,
    capacity: group.capacity,
    coverUrl: group.coverUrl,
    tags: group.tags || [],
    mode: group.mode,
    roomName: group.roomName,
    teacher: teacher ? sanitizeUser(teacher, viewer || teacher, state) : null,
    studentCount: (group.studentIds || []).length,
    joined: Boolean(viewer && canAccessGroup(viewer, group, state)),
    callAllowed: Boolean(viewer && canJoinRealtime(viewer, group))
  };
}

function buildScheduleItem(item, state) {
  const group = state.groups.find((entry) => entry.id === item.groupId);
  return {
    id: item.id,
    groupId: item.groupId,
    groupName: group ? group.name : 'Noma‘lum guruh',
    groupCode: group ? group.code : '',
    day: item.day,
    startTime: item.startTime,
    endTime: item.endTime,
    mode: item.mode,
    classroom: item.classroom,
    title: item.title
  };
}

function buildLessonSummary(item, state) {
  const group = state.groups.find((entry) => entry.id === item.groupId);
  const teacher = state.users.find((user) => user.id === item.teacherId);
  return {
    id: item.id,
    groupId: item.groupId,
    groupName: group ? group.name : 'Noma‘lum guruh',
    title: item.title,
    summary: item.summary,
    date: item.date,
    resourceUrl: item.resourceUrl,
    homework: item.homework,
    status: item.status,
    teacher: teacher ? sanitizeUser(teacher, teacher, state) : null
  };
}

function buildMessage(item, state) {
  const author = state.users.find((user) => user.id === item.authorId);
  return {
    id: item.id,
    groupId: item.groupId,
    text: item.text,
    createdAt: item.createdAt,
    author: author ? sanitizeUser(author, author, state) : null
  };
}

function sanitizeUser(target, viewer, state) {
  const isSelf = viewer && viewer.id === target.id;
  const isAdmin = viewer && viewer.role === 'admin';
  const isTeacher = target.role === 'teacher';

  const base = {
    id: target.id,
    role: target.role,
    username: target.username,
    fullName: target.fullName,
    avatarUrl: target.avatarUrl,
    bio: target.bio,
    city: target.city,
    headline: target.headline,
    subject: target.subject,
    groupIds: target.groupIds || [],
    progressScore: target.progressScore || 0,
    attendanceRate: target.attendanceRate || 0
  };

  if (isTeacher || isSelf || isAdmin) {
    base.email = target.email;
    base.phone = target.phone;
  }
  if (isSelf || isAdmin) {
    base.linkedStudentIds = target.linkedStudentIds || [];
  }
  if (target.role === 'parent') {
    base.children = (target.linkedStudentIds || [])
      .map((studentId) => state.users.find((user) => user.id === studentId))
      .filter(Boolean)
      .map((student) => ({
        id: student.id,
        fullName: student.fullName,
        avatarUrl: student.avatarUrl,
        progressScore: student.progressScore,
        attendanceRate: student.attendanceRate
      }));
  }
  return base;
}

function getAccessibleGroups(user, state) {
  if (!user) {
    return [];
  }
  if (user.role === 'admin') {
    return state.groups;
  }
  if (user.role === 'teacher') {
    return state.groups.filter((group) => group.teacherId === user.id);
  }
  if (user.role === 'student') {
    return state.groups.filter((group) => (group.studentIds || []).includes(user.id));
  }
  if (user.role === 'parent') {
    const linked = new Set(user.linkedStudentIds || []);
    return state.groups.filter((group) => (group.studentIds || []).some((studentId) => linked.has(studentId)));
  }
  return [];
}

function canAccessGroup(user, group, state) {
  return getAccessibleGroups(user, state).some((item) => item.id === group.id);
}

function canJoinRealtime(user) {
  return user && ['admin', 'teacher', 'student'].includes(user.role);
}

function getGroupMembers(group, state) {
  const members = [];
  const teacher = state.users.find((user) => user.id === group.teacherId);
  if (teacher) {
    members.push(teacher);
  }
  for (const studentId of group.studentIds || []) {
    const student = state.users.find((user) => user.id === studentId);
    if (student) {
      members.push(student);
    }
  }
  return members;
}

function buildDashboard(user, state) {
  const groups = getAccessibleGroups(user, state).map((group) => buildGroupSummary(group, state, user));
  const schedules = state.schedules
    .filter((item) => groups.some((group) => group.id === item.groupId))
    .sort(sortSchedule)
    .map((item) => buildScheduleItem(item, state))
    .slice(0, 8);
  const lessons = state.lessons
    .filter((item) => groups.some((group) => group.id === item.groupId))
    .sort((a, b) => new Date(a.date) - new Date(b.date))
    .map((item) => buildLessonSummary(item, state))
    .slice(0, 6);

  const base = {
    role: user.role,
    user: sanitizeUser(user, user, state),
    groups,
    schedules,
    lessons,
    notices: state.settings.features
  };

  if (user.role === 'admin') {
    return {
      ...base,
      metrics: [
        { label: 'O‘qituvchilar', value: state.users.filter((item) => item.role === 'teacher').length },
        { label: 'O‘quvchilar', value: state.users.filter((item) => item.role === 'student').length },
        { label: 'Guruhlar', value: state.groups.length },
        { label: 'Darslar', value: state.lessons.length }
      ],
      recentUsers: state.users
        .slice()
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
        .slice(0, 5)
        .map((item) => sanitizeUser(item, user, state))
    };
  }

  if (user.role === 'teacher') {
    const studentCount = groups.reduce((sum, group) => sum + group.studentCount, 0);
    return {
      ...base,
      metrics: [
        { label: 'Mening guruhlarim', value: groups.length },
        { label: 'O‘quvchilar', value: studentCount },
        { label: 'Yaqin darslar', value: lessons.length },
        { label: 'Bugungi sessiyalar', value: schedules.length }
      ]
    };
  }

  if (user.role === 'student') {
    return {
      ...base,
      metrics: [
        { label: 'Progress', value: `${user.progressScore}%` },
        { label: 'Davomat', value: `${user.attendanceRate}%` },
        { label: 'Faol guruhlar', value: groups.length },
        { label: 'Yaqin darslar', value: lessons.length }
      ]
    };
  }

  const children = (user.linkedStudentIds || [])
    .map((id) => state.users.find((item) => item.id === id))
    .filter(Boolean)
    .map((student) => ({
      profile: sanitizeUser(student, user, state),
      groups: getAccessibleGroups(student, state).map((group) => buildGroupSummary(group, state, user))
    }));

  return {
    ...base,
    metrics: [
      { label: 'Farzandlar', value: children.length },
      { label: 'Kuzatilayotgan guruhlar', value: groups.length },
      { label: 'O‘rtacha progress', value: `${Math.round(children.reduce((sum, item) => sum + item.profile.progressScore, 0) / Math.max(children.length, 1))}%` },
      { label: 'O‘rtacha davomat', value: `${Math.round(children.reduce((sum, item) => sum + item.profile.attendanceRate, 0) / Math.max(children.length, 1))}%` }
    ],
    children
  };
}

function sortSchedule(a, b) {
  const order = ['Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba', 'Yakshanba'];
  return order.indexOf(a.day) - order.indexOf(b.day) || a.startTime.localeCompare(b.startTime);
}

function matchesSearch(query, values) {
  if (!query) {
    return true;
  }
  return values.some((value) => cleanString(value).toLowerCase().includes(query));
}

function mergeSettings(current, patch) {
  const themeDefaults = getDefaultThemeModes();
  const mergedLightTheme = normalizeThemePalette(
    {
      ...((current.themeModes && current.themeModes.light) || current.theme || {}),
      ...(patch.theme || {}),
      ...((patch.themeModes && patch.themeModes.light) || {})
    },
    themeDefaults.light
  );
  const mergedDarkTheme = normalizeThemePalette(
    {
      ...((current.themeModes && current.themeModes.dark) || {}),
      ...((patch.themeModes && patch.themeModes.dark) || {})
    },
    themeDefaults.dark
  );
  const nextThemeMode = ['light', 'dark'].includes(cleanString(patch.defaultThemeMode).toLowerCase())
    ? cleanString(patch.defaultThemeMode).toLowerCase()
    : current.defaultThemeMode || 'light';

  return {
    ...current,
    ...compactObject({
      features: Array.isArray(patch.features) ? patch.features : current.features,
      testimonials: Array.isArray(patch.testimonials) ? patch.testimonials : current.testimonials,
      faq: Array.isArray(patch.faq) ? patch.faq : current.faq,
      gallery: Array.isArray(patch.gallery) ? patch.gallery : current.gallery
    }),
    brand: {
      ...current.brand,
      ...(patch.brand || {})
    },
    theme: mergedLightTheme,
    themeModes: {
      light: mergedLightTheme,
      dark: mergedDarkTheme
    },
    defaultThemeMode: nextThemeMode,
    hero: {
      ...current.hero,
      ...(patch.hero || {})
    },
    contact: {
      ...current.contact,
      ...(patch.contact || {})
    },
    about: {
      ...current.about,
      ...(patch.about || {})
    },
    updatedAt: nowIso()
  };
}

function syncMemberships(state) {
  for (const user of state.users) {
    if (user.role !== 'admin') {
      user.groupIds = [];
    }
  }
  for (const group of state.groups) {
    group.studentIds = uniqueArray(group.studentIds || []);
  }
  for (const group of state.groups) {
    const teacher = state.users.find((user) => user.id === group.teacherId && user.role === 'teacher');
    if (teacher) {
      teacher.groupIds = uniqueArray([...(teacher.groupIds || []), group.id]);
    }
    for (const studentId of group.studentIds || []) {
      const student = state.users.find((user) => user.id === studentId && user.role === 'student');
      if (student) {
        student.groupIds = uniqueArray([...(student.groupIds || []), group.id]);
      }
    }
  }
}

function setStudentGroups(state, studentId, nextGroupIds) {
  for (const group of state.groups) {
    group.studentIds = (group.studentIds || []).filter((id) => id !== studentId);
    if (nextGroupIds.includes(group.id)) {
      group.studentIds.push(studentId);
    }
  }
  syncMemberships(state);
}

function normalizeGroupPayload(body) {
  return {
    name: cleanString(body.name),
    code: cleanString(body.code),
    subject: cleanString(body.subject),
    level: cleanString(body.level),
    teacherId: cleanString(body.teacherId),
    description: cleanString(body.description),
    capacity: Number(body.capacity || 0),
    coverUrl: cleanString(body.coverUrl),
    mode: cleanString(body.mode),
    roomName: cleanString(body.roomName),
    tags: ensureArray(body.tags),
    studentIds: ensureArray(body.studentIds)
  };
}

function normalizeSchedulePayload(body) {
  return {
    groupId: cleanString(body.groupId),
    day: cleanString(body.day),
    startTime: cleanString(body.startTime),
    endTime: cleanString(body.endTime),
    mode: cleanString(body.mode),
    classroom: cleanString(body.classroom),
    title: cleanString(body.title)
  };
}

function normalizeLessonPayload(body) {
  return {
    groupId: cleanString(body.groupId),
    teacherId: cleanString(body.teacherId),
    title: cleanString(body.title),
    summary: cleanString(body.summary),
    date: cleanString(body.date),
    resourceUrl: cleanString(body.resourceUrl),
    homework: cleanString(body.homework),
    status: cleanString(body.status)
  };
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { userId, expiresAt: Date.now() + SESSION_TTL_MS });
  return token;
}

function extractToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7);
  }
  return cleanString(req.query.token);
}

function getUserFromToken(state, token) {
  if (!token) {
    return null;
  }
  const session = sessions.get(token);
  if (!session || session.expiresAt < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return state.users.find((user) => user.id === session.userId) || null;
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ ok: false, message: 'Davom etish uchun tizimga kiring.' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ ok: false, message: 'Bu sahifa faqat admin uchun.' });
  }
  next();
}

function isCloudinaryConfigured() {
  return Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);
}

function isTurnConfigured() {
  return getTurnUrls().length > 0 && Boolean(process.env.EXPRESSTURN_SECRET || (process.env.EXPRESSTURN_USERNAME && process.env.EXPRESSTURN_PASSWORD));
}

function buildIceServers(userId) {
  const servers = [{ urls: ['stun:stun.l.google.com:19302'] }];
  const urls = getTurnUrls();
  if (!urls.length) {
    return servers;
  }

  if (process.env.EXPRESSTURN_USERNAME && process.env.EXPRESSTURN_PASSWORD) {
    servers.push({
      urls,
      username: process.env.EXPRESSTURN_USERNAME,
      credential: process.env.EXPRESSTURN_PASSWORD
    });
    return dedupeIceServers(servers);
  }

  if (process.env.EXPRESSTURN_SECRET) {
    const username = `${Math.floor(Date.now() / 1000) + 3600}:${userId}`;
    const credential = crypto.createHmac('sha1', process.env.EXPRESSTURN_SECRET).update(username).digest('base64');
    servers.push({
      urls,
      username,
      credential
    });
  }

  return dedupeIceServers(servers);
}

function getTurnUrls() {
  const raw = cleanString(process.env.EXPRESSTURN_HOST || process.env.EXPRESSTURN_URLS || '');
  if (!raw) {
    return [];
  }
  return uniqueArray(
    raw
      .split(',')
      .map((item) => cleanString(item))
      .filter(Boolean)
      .flatMap((item) => {
        if (/^(turn:|turns:|stun:|stuns:)/i.test(item)) {
          return [item];
        }
        return [`turn:${item}:3478?transport=udp`, `turn:${item}:3478?transport=tcp`, `turns:${item}:5349?transport=tcp`];
      })
  );
}

function dedupeIceServers(servers) {
  return servers.map((entry) => ({
    ...entry,
    urls: uniqueArray(Array.isArray(entry.urls) ? entry.urls : [entry.urls])
  }));
}

function addPresence(registry, groupId, userId) {
  if (!registry.has(groupId)) {
    registry.set(groupId, new Set());
  }
  registry.get(groupId).add(userId);
}

function removePresence(registry, groupId, userId) {
  if (!registry.has(groupId)) {
    return;
  }
  registry.get(groupId).delete(userId);
  if (registry.get(groupId).size === 0) {
    registry.delete(groupId);
  }
}

function getPresenceUsers(registry, groupId, state) {
  const ids = [...(registry.get(groupId) || new Set())];
  return ids
    .map((userId) => state.users.find((user) => user.id === userId))
    .filter(Boolean)
    .map((user) => sanitizeUser(user, user, state));
}

function emitPresence(groupId, eventName, registry, state = store.getState()) {
  io.to(eventName === 'group:presence' ? `group:${groupId}` : `call:${groupId}`).emit(eventName, {
    groupId,
    users: getPresenceUsers(registry, groupId, state)
  });
}

function addSocketUser(userId, socketId) {
  if (!socketUsers.has(userId)) {
    socketUsers.set(userId, new Set());
  }
  socketUsers.get(userId).add(socketId);
}

function removeSocketUser(userId, socketId) {
  if (!socketUsers.has(userId)) {
    return;
  }
  socketUsers.get(userId).delete(socketId);
  if (socketUsers.get(userId).size === 0) {
    socketUsers.delete(userId);
  }
}

function handleAppError(res, error) {
  if (error instanceof AppError) {
    res.status(error.statusCode).json({ ok: false, message: error.message });
    return;
  }
  throw error;
}

class AppError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

function buildFavicon() {
  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
      <defs>
        <linearGradient id="g" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0%" stop-color="#16c4b7" />
          <stop offset="100%" stop-color="#ff8c42" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="18" fill="#06101d" />
      <path d="M18 18h28v8H26v10h16v8H26v12h-8V18Z" fill="url(#g)"/>
    </svg>
  `;
}
