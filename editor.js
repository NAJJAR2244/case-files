(function () {
  "use strict";

  var STORE_KEY = "fivem_cases_store_v2";
  var LEGACY_KEY = "fivem_case_file_v1";
  var PIN_KEY = "fivem_dossier_edit_pin";
  var SESSION_USER_KEY = "fivem_dossier_session_user_id";
  var isHttpMode = window.location.protocol === "http:" || window.location.protocol === "https:";
  var serverSyncAvailable = false;
  var serverRequiresPin = false;
  var syncTimer = null;
  var metaSyncTimer = null;
  var clientId = "cl_" + Math.random().toString(36).slice(2, 10);
  var liveEventSource = null;

  function uid(prefix) {
    return (prefix || "id") + "_" + Math.random().toString(36).slice(2, 9);
  }

  // Pure-JS synchronous SHA-256 hex digest (works on file://, http://, and https://)
  function sha256Hex(ascii) {
    function rightRotate(value, amount) {
      return (value >>> amount) | (value << (32 - amount));
    }
    var mathPow = Math.pow;
    var maxWord = mathPow(2, 32);
    var result = "";
    var words = [];
    var str = unescape(encodeURIComponent(String(ascii || "")));
    var asciiBitLength = str.length * 8;
    var hash = (sha256Hex.h = sha256Hex.h || []);
    var k = (sha256Hex.k = sha256Hex.k || []);
    var primeCounter = k.length;
    var isComposite = {};
    for (var candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (var i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    str += "\x80";
    while ((str.length % 64) - 56) str += "\x00";
    for (var idx = 0; idx < str.length; idx++) {
      var j = str.charCodeAt(idx);
      words[idx >> 2] |= j << (((3 - idx) % 4) * 8);
    }
    words[words.length] = (asciiBitLength / maxWord) | 0;
    words[words.length] = asciiBitLength;
    for (var j2 = 0; j2 < words.length; ) {
      var w = words.slice(j2, (j2 += 16));
      var oldHash = hash.slice(0);
      hash = hash.slice(0, 8);
      for (var r = 0; r < 64; r++) {
        var w15 = w[r - 15], w2 = w[r - 2];
        var a = hash[0], e = hash[4];
        var temp1 =
          hash[7] +
          (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
          ((e & hash[5]) ^ (~e & hash[6])) +
          k[r] +
          (w[r] =
            r < 16
              ? w[r]
              : (w[r - 16] +
                  (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                  w[r - 7] +
                  (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
                0);
        var temp2 =
          (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
          ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(temp1 + temp2) | 0].concat(hash);
        hash[4] = (hash[4] + temp1) | 0;
      }
      for (var m = 0; m < 8; m++) hash[m] = (hash[m] + oldHash[m]) | 0;
    }
    for (var n = 0; n < 8; n++) {
      for (var p = 3; p + 1; p--) {
        var b = (hash[n] >> (p * 8)) & 255;
        result += (b < 16 ? "0" : "") + b.toString(16);
      }
    }
    return result;
  }

  function generateSalt() {
    var rnd = Math.random().toString(36).slice(2, 8);
    var ts = Date.now().toString(36).slice(-4);
    return rnd + ts;
  }

  function hashPassword(pwd) {
    var raw = String(pwd || "");
    var salt = generateSalt();
    return salt + "$" + sha256Hex(salt + raw);
  }

  function verifyPassword(pwd, storedHash) {
    var raw = String(pwd || "");
    var stored = String(storedHash || "");
    if (!stored) return false;
    var sep = stored.indexOf("$");
    if (sep !== -1) {
      var salt = stored.slice(0, sep);
      var digest = stored.slice(sep + 1);
      return sha256Hex(salt + raw) === digest;
    }
    return sha256Hex(raw) === stored;
  }

  function defaultDepartments() {
    return [
      { id: "general", name: "القضايا العامة", icon: "📁", color: "#c59d5f" },
      { id: "swat", name: "القوات الخاصة (SWAT)", icon: "🛡️", color: "#ef4444" },
      { id: "cid", name: "المباحث والتحريات", icon: "🔍", color: "#3b82f6" },
      { id: "court", name: "قضايا المحكمة العليا", icon: "⚖️", color: "#10b981" },
      { id: "classified", name: "الملفات السرية", icon: "🕵️", color: "#a855f7" },
      { id: "closed", name: "القضايا المغلقة", icon: "🔒", color: "#64748b" }
    ];
  }

  function defaultUsers() {
    return [
      {
        id: "usr_admin",
        username: "admin",
        passwordHash: hashPassword("admin123"),
        displayName: "مدير النظام",
        badge: "ADMIN",
        role: "admin",
        active: true,
        canCreateCases: true,
        canMoveCases: true,
        canDeleteCases: true,
        canExport: true,
        deptPerms: {},
        casePerms: {}
      }
    ];
  }

  function defaultSettings() {
    return {
      requireLogin: true,
      allowPublicCourtLinks: true,
      sessionTimeoutMins: 60,
      firebaseApiKey: ""
    };
  }

  function createCaseFromTemplate(tplKey, indexNum, deptId) {
    var today = new Date().toISOString().slice(0, 10).replace(/-/g, "/");
    var numStr = "CASE-2026-0" + String(420 + (indexNum || 1));
    var targetDept = deptId && deptId !== "all" ? deptId : "general";

    if (tplKey === "evidence-folder") {
      return {
        id: uid("case"),
        departmentId: targetDept,
        meta: {
          agency: "وحدة الأدلة الجنائية — Evidence Division",
          caseNumber: numStr,
          stamp: "EVIDENCE",
          title: "ملف أدلة وتحري جنائي #" + (indexNum || 1),
          subtitle: "مجلد أدلة مرفق متضمن صور ومقاطع ومضبوطات موثقة",
          suspect: "اسم المتهم",
          suspectId: "—",
          officer: "المحقق المسؤول",
          date: today,
          court: "المحكمة الجنائية العليا",
          logo: "",
          theme: "manila-evidence",
          watermark: "on"
        },
        pages: [
          buildPageFromTemplate("evidence", 1),
          buildPageFromTemplate("seized-items", 2),
          buildPageFromTemplate("medical-forensic", 3)
        ]
      };
    }

    if (tplKey === "top-secret") {
      return {
        id: uid("case"),
        departmentId: targetDept === "general" ? "classified" : targetDept,
        meta: {
          agency: "الاستخبارات والتحقيقات السرية — CLASSIFIED",
          caseNumber: "TS-2026-0" + String(100 + (indexNum || 1)),
          stamp: "TOP SECRET",
          title: "ملف استخباراتي سري للغاية #" + (indexNum || 1),
          subtitle: "سري للغاية — يقتصر الاطلاع على المصرح لهم أمنياً فقط",
          suspect: "الهدف المشتبه به",
          suspectId: "—",
          officer: "ضابط الاستخبارات",
          date: today,
          court: "الدائرة الأمنية الخاصة",
          logo: "",
          theme: "top-secret",
          watermark: "on"
        },
        pages: [
          buildPageFromTemplate("surveillance", 1),
          buildPageFromTemplate("evidence", 2)
        ]
      };
    }

    if (tplKey === "swat-raid") {
      return {
        id: uid("case"),
        departmentId: targetDept === "general" ? "swat" : targetDept,
        meta: {
          agency: "Special Weapons and Tactics — SWAT",
          caseNumber: "SWAT-OP-" + String(10 + (indexNum || 1)),
          stamp: "SWAT OPERATION",
          title: "تقرير عملية ومداهمة خاصة #" + (indexNum || 1),
          subtitle: "توثيق ميداني لمجريات العملية والمضبوطات والمشاركين",
          suspect: "الهدف / التنظيم",
          suspectId: "—",
          officer: "قائد العملية",
          date: today,
          court: "وزارة العدل",
          logo: "",
          theme: "swat-tactical",
          watermark: "on"
        },
        pages: [
          buildPageFromTemplate("incident", 1),
          buildPageFromTemplate("seized-items", 2),
          buildPageFromTemplate("evidence", 3)
        ]
      };
    }

    if (tplKey === "court-lawsuit") {
      return {
        id: uid("case"),
        departmentId: targetDept === "general" ? "court" : targetDept,
        meta: {
          agency: "النيابة العامة / هيئة الادعاء — DOJ",
          caseNumber: numStr,
          stamp: "محال للمحكمة",
          title: "صحيفة دعوى قضائية #" + (indexNum || 1),
          subtitle: "لائحة دعوى رسمية مرفوعة لهيئة المحكمة الموقرة",
          suspect: "المدعى عليه",
          suspectId: "—",
          officer: "المدعي العام",
          date: today,
          court: "المحكمة العليا — لوس سانتوس",
          logo: "",
          theme: "classic",
          watermark: "on"
        },
        pages: [
          buildPageFromTemplate("incident", 1),
          buildPageFromTemplate("interrogation", 2),
          buildPageFromTemplate("indictment", 3)
        ]
      };
    }

    if (tplKey === "field-report") {
      return {
        id: uid("case"),
        departmentId: targetDept,
        meta: {
          agency: "إدارة الأمن العام — LSPD",
          caseNumber: numStr,
          stamp: "محضر ضبط",
          title: "محضر ضبط ميداني سريع #" + (indexNum || 1),
          subtitle: "تقرير واقعة ميدانية مرفق بالأدلة",
          suspect: "اسم المتهم",
          suspectId: "—",
          officer: "الضابط المحرر",
          date: today,
          court: "المحكمة الجزئية",
          logo: "",
          theme: "vintage",
          watermark: "on"
        },
        pages: [buildPageFromTemplate("incident", 1)]
      };
    }

    // Default: full-criminal
    return {
      id: uid("case"),
      departmentId: targetDept,
      meta: {
        agency: "إدارة التحقيقات الجنائية — LSPD / DOJ",
        caseNumber: numStr,
        stamp: "قيد التحقيق",
        title: "ملف قضية جنائية متكاملة #" + (indexNum || 1),
        subtitle: "ملف تحقيق رسمي مرفوع أمام المحكمة المختصة",
        suspect: "اسم المتهم",
        suspectId: "—",
        officer: "اسم المحقق",
        date: today,
        court: "المحكمة الجنائية العليا — لوس سانتوس",
        logo: "",
        theme: "classic",
        watermark: "on"
      },
      pages: [
        buildPageFromTemplate("incident", 1),
        buildPageFromTemplate("evidence", 2),
        buildPageFromTemplate("interrogation", 3),
        buildPageFromTemplate("indictment", 4)
      ]
    };
  }

  function createBlankCase(indexNum) {
    return createCaseFromTemplate("full-criminal", indexNum, "general");
  }

  function normalizeCase(c, idx) {
    var copy = JSON.parse(JSON.stringify(c || {}));
    if (!copy.id) copy.id = uid("case");
    if (!copy.departmentId) copy.departmentId = "general";
    var rawIds = Array.isArray(copy.assignedUserIds)
      ? copy.assignedUserIds
      : copy.assignedUserId
      ? [copy.assignedUserId]
      : [];
    var seenIds = {};
    copy.assignedUserIds = rawIds.filter(function (idVal) {
      var s = String(idVal || "").trim();
      if (!s || seenIds[s]) return false;
      seenIds[s] = true;
      return true;
    });
    copy.assignedUserId = copy.assignedUserIds[0] || "";
    copy.isLocked = Boolean(copy.isLocked);
    copy.lockedBy = copy.lockedBy || "";
    copy.lockedAt = copy.lockedAt || "";
    copy.lockedFromDeptId = copy.lockedFromDeptId || "";
    copy.lockedFromDeptName = copy.lockedFromDeptName || "";
    copy.meta = copy.meta || {};
    if (!copy.meta.theme) copy.meta.theme = "classic";
    if (!copy.meta.watermark) copy.meta.watermark = "on";
    if (!copy.meta.suspectStatus) copy.meta.suspectStatus = "قيد التحقيق";
    if (!Array.isArray(copy.pages) || !copy.pages.length) {
      copy.pages = createBlankCase(idx + 1).pages;
    }
    return copy;
  }

  function normalizeUser(u) {
    var copy = JSON.parse(JSON.stringify(u || {}));
    if (!copy.id) copy.id = uid("usr");
    copy.username = String(copy.username || "").trim();
    copy.displayName = String(copy.displayName || copy.username || "مستخدم");
    copy.badge = String(copy.badge || (copy.role === "admin" ? "ADMIN" : "AGENT"));
    copy.role = copy.role === "admin" ? "admin" : "member";
    copy.active = copy.active !== false;
    copy.canCreateCases = copy.canCreateCases !== false;
    copy.canMoveCases = Boolean(copy.canMoveCases);
    copy.canDeleteCases = Boolean(copy.canDeleteCases);
    copy.canExport = copy.canExport !== false;
    copy.deptPerms = copy.deptPerms || {};
    copy.casePerms = copy.casePerms || {};
    return copy;
  }

  function normalizeFirebaseUrl(raw) {
    var u = String(raw || "").trim();
    if (!u) return "";
    u = u.replace(/\/+$/, "").replace(/\.json$/i, "");
    if (!/^https?:\/\//i.test(u)) u = "https://" + u;
    return u;
  }

  function getConfigFallback() {
    if (window.CASE_DOSSIER_CONFIG && Array.isArray(window.CASE_DOSSIER_CONFIG.cases) && window.CASE_DOSSIER_CONFIG.cases.length) {
      var cfg = window.CASE_DOSSIER_CONFIG;
      return {
        isInitialTemplate: Boolean(cfg.isInitialTemplate),
        updatedAt: Number(cfg.updatedAt) || Date.now(),
        activeCaseId: cfg.activeCaseId || cfg.cases[0].id,
        firebaseUrl: normalizeFirebaseUrl(cfg.firebaseUrl || ""),
        settings: Object.assign(defaultSettings(), cfg.settings || {}),
        departments: Array.isArray(cfg.departments) && cfg.departments.length ? cfg.departments : defaultDepartments(),
        users: Array.isArray(cfg.users) && cfg.users.length ? cfg.users.map(normalizeUser) : defaultUsers(),
        auditLog: Array.isArray(cfg.auditLog) ? cfg.auditLog : [],
        cases: cfg.cases.map(normalizeCase)
      };
    }
    var first = createBlankCase(1);
    return {
      isInitialTemplate: true,
      updatedAt: Date.now(),
      activeCaseId: first.id,
      firebaseUrl: "",
      settings: defaultSettings(),
      departments: defaultDepartments(),
      users: defaultUsers(),
      auditLog: [],
      cases: [first]
    };
  }

  function loadInitialStore() {
    var cfgStore = getConfigFallback();
    var localStore = null;

    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.cases) && parsed.cases.length) {
          localStore = {
            isInitialTemplate: false,
            updatedAt: Number(parsed.updatedAt) || Date.now(),
            activeCaseId: parsed.activeCaseId || parsed.cases[0].id,
            firebaseUrl: normalizeFirebaseUrl(cfgStore.firebaseUrl || parsed.firebaseUrl || ""),
            settings: Object.assign(defaultSettings(), parsed.settings || cfgStore.settings),
            departments:
              Array.isArray(parsed.departments) && parsed.departments.length
                ? parsed.departments
                : cfgStore.departments,
            users: Array.isArray(parsed.users) && parsed.users.length ? parsed.users.map(normalizeUser) : cfgStore.users,
            auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog : cfgStore.auditLog,
            cases: parsed.cases.map(normalizeCase)
          };
        }
      } else {
        var legacyRaw = localStorage.getItem(LEGACY_KEY);
        if (legacyRaw) {
          var legacy = JSON.parse(legacyRaw);
          if (legacy && legacy.meta && Array.isArray(legacy.pages)) {
            var migrated = normalizeCase({ id: uid("case"), meta: legacy.meta, pages: legacy.pages }, 0);
            localStore = {
              isInitialTemplate: false,
              updatedAt: Date.now(),
              activeCaseId: migrated.id,
              firebaseUrl: cfgStore.firebaseUrl || "",
              settings: cfgStore.settings,
              departments: cfgStore.departments,
              users: cfgStore.users,
              auditLog: [],
              cases: [migrated].concat(cfgStore.cases)
            };
          }
        }
      }
    } catch (e) {
      // ignore storage errors
    }

    if (isHttpMode) {
      if (cfgStore.isInitialTemplate && localStore) {
        return localStore;
      }
      return cfgStore;
    }

    return localStore || cfgStore;
  }

  function ensureClosedDepartment() {
    if (!store) return;
    if (!Array.isArray(store.departments)) store.departments = defaultDepartments();
    var hasClosed = store.departments.some(function (d) {
      return d.id === "closed";
    });
    if (!hasClosed) {
      store.departments.push({ id: "closed", name: "القضايا المغلقة", icon: "🔒", color: "#64748b" });
    }
  }

  var store = loadInitialStore();
  ensureClosedDepartment();
  var currentUser = null;

  var urlParams = new URLSearchParams(window.location.search);
  var requestedCaseId = urlParams.get("case");
  var requestedMode = urlParams.get("mode");
  var requestedFb = urlParams.get("fb");
  if (requestedFb) {
    store.firebaseUrl = normalizeFirebaseUrl(requestedFb);
  }

  // Permissions & Investigation Helpers
  function getCaseAssignedIds(caseObj) {
    if (!caseObj) return [];
    if (Array.isArray(caseObj.assignedUserIds) && caseObj.assignedUserIds.length) {
      return caseObj.assignedUserIds;
    }
    return caseObj.assignedUserId ? [caseObj.assignedUserId] : [];
  }

  function isUserAssignedToCase(user, caseObj) {
    if (!user || !caseObj) return false;
    return getCaseAssignedIds(caseObj).indexOf(user.id) !== -1;
  }

  function getCaseAccess(user, caseObj) {
    if (!caseObj) return "none";
    if (!store.settings || store.settings.requireLogin === false) {
      if (caseObj.isLocked && user && user.role !== "admin") return "view";
      return "manage";
    }
    if (requestedMode === "court" && store.settings.allowPublicCourtLinks !== false) return "view";
    if (!user) return "none";
    if (user.role === "admin") return "manage";

    var caseOverride = user.casePerms && user.casePerms[caseObj.id];
    var baseAccess = "none";
    if (caseOverride) {
      baseAccess = caseOverride;
    } else {
      var deptId = caseObj.departmentId || "general";
      var deptPerm = (user.deptPerms && user.deptPerms[deptId]) || "none";
      if (deptPerm === "none" && caseObj.isLocked && caseObj.lockedFromDeptId) {
        deptPerm = (user.deptPerms && user.deptPerms[caseObj.lockedFromDeptId]) || "none";
      }
      if (isUserAssignedToCase(user, caseObj)) {
        baseAccess = deptPerm === "manage" ? "manage" : "edit";
      } else {
        baseAccess = deptPerm;
      }
    }
    if (baseAccess === "none") return "none";
    if (caseObj.isLocked) return "view";
    return baseAccess;
  }

  function getSuspectPriorCases(targetCase) {
    if (!targetCase || !targetCase.meta) return [];
    var sid = String(targetCase.meta.suspectId || "").trim().toLowerCase();
    var sname = String(targetCase.meta.suspect || "").trim().toLowerCase();
    if (!sid && sname.length < 3) return [];
    return (store.cases || []).filter(function (c) {
      if (!c || c.id === targetCase.id || !c.meta) return false;
      var oid = String(c.meta.suspectId || "").trim().toLowerCase();
      var oname = String(c.meta.suspect || "").trim().toLowerCase();
      var matchId = Boolean(sid && oid && sid === oid);
      var matchName = Boolean(sname.length >= 3 && oname && sname === oname);
      return matchId || matchName;
    });
  }

  function prepareCaseForViewer(caseObj) {
    if (!caseObj) return caseObj;
    var copy = JSON.parse(JSON.stringify(caseObj));
    copy.meta = copy.meta || {};
    copy.meta.rapCount = getSuspectPriorCases(caseObj).length;
    copy.meta.closedOriginLabel = caseObj.isLocked
      ? caseObj.lockedFromDeptName ||
        (caseObj.lockedFromDeptId ? getDeptObj(caseObj.lockedFromDeptId).name : "")
      : "";
    return copy;
  }

  function getDeptAccess(user, deptId) {
    if (!store.settings || store.settings.requireLogin === false) return "manage";
    if (!user) return "none";
    if (user.role === "admin") return "manage";
    var direct = (user.deptPerms && user.deptPerms[deptId]) || "none";
    if (direct !== "none") return direct;
    // Also show department if user has a per-case override inside it
    var hasCaseInDept = store.cases.some(function (c) {
      return (c.departmentId || "general") === deptId && getCaseAccess(user, c) !== "none";
    });
    return hasCaseInDept ? "view" : "none";
  }

  function getVisibleCases() {
    if (!store.settings || store.settings.requireLogin === false) return store.cases;
    if (requestedMode === "court" && store.settings.allowPublicCourtLinks !== false) {
      return store.cases;
    }
    return store.cases.filter(function (c) {
      return getCaseAccess(currentUser, c) !== "none";
    });
  }

  function getActiveCase() {
    var visible = getVisibleCases();
    var pool = visible.length ? visible : [];
    var found = pool.find(function (c) {
      return c.id === store.activeCaseId;
    });
    if (!found && pool.length) {
      found = pool[0];
      store.activeCaseId = found.id;
    }
    return found || null;
  }

  var state = getActiveCase() || store.cases[0];
  var selectedPageId = state && state.pages[0] ? state.pages[0].id : null;
  var lastAddedBlockId = null;
  var undoStack = [];
  var undoBtnEl = document.getElementById("btn-undo-edit");

  function updateUndoButton() {
    if (undoBtnEl) {
      undoBtnEl.disabled = undoStack.length === 0;
    }
  }

  function pushUndo() {
    undoStack.push(
      JSON.stringify({
        activeCaseId: store.activeCaseId,
        selectedPageId: selectedPageId,
        cases: store.cases
      })
    );
    if (undoStack.length > 30) undoStack.shift();
    updateUndoButton();
  }

  function performUndo() {
    if (!undoStack.length) return;
    var snap = JSON.parse(undoStack.pop());
    store.cases = snap.cases;
    store.activeCaseId = snap.activeCaseId;
    state = getActiveCase() || store.cases[0];
    selectedPageId = snap.selectedPageId;
    if (state && !getSelectedPage()) {
      selectedPageId = state.pages[0] ? state.pages[0].id : null;
    }
    updateUndoButton();
    populateCoverInputs();
    renderPagesList();
    renderSelectedPageEditor();
    refreshAll(true);
    showToast("تم التراجع عن آخر تعديل ↩️");
  }

  if (undoBtnEl) {
    undoBtnEl.addEventListener("click", performUndo);
  }

  var autosaveStatusEl = document.getElementById("autosave-status");
  var syncPillEl = document.getElementById("config-sync-pill");
  var syncStatusBoxEl = document.getElementById("config-sync-status-box");
  var liveConfigPreviewEl = document.getElementById("live-config-preview");
  var toastEl = document.getElementById("toast-banner");
  var toastTimer = null;

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.remove("show");
    }, 2800);
  }

  function inferAuditCategory(actionText) {
    var t = String(actionText || "");
    if (t.indexOf("دخول") !== -1 || t.indexOf("خروج") !== -1 || t.indexOf("كلمة المرور") !== -1 || t.indexOf("الجلسة") !== -1) {
      return "auth";
    }
    if (t.indexOf("توقيع") !== -1 || t.indexOf("تصدير") !== -1 || t.indexOf("PDF") !== -1 || t.indexOf("HTML") !== -1) {
      return "export";
    }
    if (t.indexOf("مستخدم") !== -1 || t.indexOf("قسم") !== -1 || t.indexOf("صلاحيات") !== -1 || t.indexOf("حماية") !== -1) {
      return "admin";
    }
    if (t.indexOf("إنشاء") !== -1 || t.indexOf("حذف") !== -1 || t.indexOf("نقل") !== -1 || t.indexOf("تكرار") !== -1 || t.indexOf("قفل") !== -1 || t.indexOf("إسناد") !== -1) {
      return "cases";
    }
    return "edits";
  }

  function addAudit(actionText, category, targetCase) {
    if (!Array.isArray(store.auditLog)) store.auditLog = [];
    var now = new Date();
    var timeStr =
      now.toISOString().slice(0, 10) +
      " " +
      String(now.getHours()).padStart(2, "0") +
      ":" +
      String(now.getMinutes()).padStart(2, "0") +
      ":" +
      String(now.getSeconds()).padStart(2, "0");
    var actor = currentUser ? currentUser.displayName + " (@" + currentUser.username + ")" : "النظام";
    var refCase = targetCase || state || null;
    var caseNum = refCase && refCase.meta ? refCase.meta.caseNumber || "" : "";
    store.auditLog.unshift({
      id: uid("log"),
      time: timeStr,
      user: actor,
      category: category || inferAuditCategory(actionText),
      caseNumber: caseNum,
      action: actionText
    });
    if (store.auditLog.length > 400) store.auditLog.length = 400;
    renderAdminAuditLog();
    if (activeScreen === "logs") renderLogsView();
    scheduleMetaSync();
  }

  function exportAuditLogs(format) {
    var logs = (store.auditLog || []).slice();
    var dateStamp = new Date().toISOString().slice(0, 10);
    if (format === "json") {
      var jsonBlob = new Blob([JSON.stringify(logs, null, 2)], { type: "application/json;charset=utf-8" });
      var aJ = document.createElement("a");
      aJ.href = URL.createObjectURL(jsonBlob);
      aJ.download = "doj-audit-logs-" + dateStamp + ".json";
      aJ.click();
      URL.revokeObjectURL(aJ.href);
      showToast("تم تصدير سجل اللوقات (JSON) ✅");
      return;
    }

    function csvCell(v) {
      return '"' + String(v || "").replace(/"/g, '""') + '"';
    }
    var catNames = {
      edits: "تعديلات قضايا",
      cases: "إدارة قضايا",
      auth: "دخول وأمان",
      admin: "إدارة وصلاحيات",
      export: "تصدير وتوقيع"
    };
    var lines = [["الوقت والتاريخ", "المستخدم", "التصنيف", "رقم القضية", "العملية"].map(csvCell).join(",")];
    logs.forEach(function (l) {
      var cat = l.category || inferAuditCategory(l.action);
      lines.push(
        [l.time || "", l.user || "", catNames[cat] || cat, l.caseNumber || "—", l.action || ""].map(csvCell).join(",")
      );
    });
    var csvBlob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    var aC = document.createElement("a");
    aC.href = URL.createObjectURL(csvBlob);
    aC.download = "doj-audit-logs-" + dateStamp + ".csv";
    aC.click();
    URL.revokeObjectURL(aC.href);
    showToast("تم تصدير سجل اللوقات (CSV / Excel) ✅");
  }

  function buildConfigJsString(forPreview) {
    var payload = {
      isInitialTemplate: false,
      updatedAt: store.updatedAt,
      activeCaseId: store.activeCaseId,
      firebaseUrl: store.firebaseUrl || "",
      settings: store.settings,
      departments: store.departments,
      users: store.users,
      auditLog: store.auditLog,
      cases: store.cases
    };

    if (forPreview) {
      payload = JSON.parse(JSON.stringify(payload));
      payload.cases.forEach(function (c) {
        if (c.meta && c.meta.logo && c.meta.logo.indexOf("data:") === 0) {
          c.meta.logo = "[IMAGE_DATA_URL_" + c.meta.logo.length + "_BYTES]";
        }
        (c.pages || []).forEach(function (p) {
          (p.blocks || []).forEach(function (b) {
            if (b.type === "image" && b.src && b.src.indexOf("data:") === 0) {
              b.src = "[IMAGE_DATA_URL_" + b.src.length + "_BYTES]";
            }
          });
        });
      });
    }

    return "window.CASE_DOSSIER_CONFIG = " + JSON.stringify(payload, null, 2) + ";\n";
  }

  function updateSyncIndicators(statusKind, customMsg) {
    if (syncPillEl) {
      syncPillEl.className = "sync-pill " + (statusKind === "synced" ? "synced" : "local-only");
      syncPillEl.textContent = customMsg;
    }
    if (syncStatusBoxEl) {
      if (store.firebaseUrl) {
        syncStatusBoxEl.innerHTML =
          '<strong style="color:#86efac;">☁️ متصل بقاعدة Firebase:</strong> جميع القضايا والمستخدمين والأقسام والصلاحيات تتزامن مع السحابة تلقائياً.';
      } else if (statusKind === "synced") {
        syncStatusBoxEl.innerHTML =
          '<strong style="color:#86efac;">🟢 متصل بسيرفر المزامنة المباشرة:</strong> أي تعديل تسويه ينحفظ فوراً داخل <code>config.js</code>.';
      } else {
        syncStatusBoxEl.innerHTML =
          '<strong style="color:#fde047;">🟡 وضع المتصفح المحلي:</strong> البيانات محفوظة في المتصفح. للمشاركة الجماعية شغّل <code>start.bat</code> أو اربط Firebase.';
      }
    }
  }

  function getAuthHeaders() {
    var headers = { "Content-Type": "application/json" };
    var pin = "";
    try {
      pin = sessionStorage.getItem(PIN_KEY) || "";
    } catch (e) {
      // ignore
    }
    if (pin) headers["x-edit-pin"] = pin;
    return headers;
  }

  function promptPinAndRetry(retryFn) {
    var entered = prompt("هذا السيرفر محمي برمز تعديل (EDIT_PIN). أدخل الرمز للمتابعة:");
    if (entered == null) return;
    try {
      sessionStorage.setItem(PIN_KEY, entered.trim());
    } catch (e) {
      // ignore
    }
    retryFn();
  }

  function pushConfigToServer() {
    if (!serverSyncAvailable) return;
    fetch("/api/save-config", {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify({
        clientId: clientId,
        updatedAt: store.updatedAt,
        activeCaseId: store.activeCaseId,
        firebaseUrl: store.firebaseUrl || "",
        settings: store.settings,
        departments: store.departments,
        users: store.users,
        auditLog: store.auditLog,
        cases: store.cases
      })
    })
      .then(function (r) {
        if (r.status === 401) {
          promptPinAndRetry(pushConfigToServer);
          return null;
        }
        return r.json();
      })
      .then(function (res) {
        if (res && res.ok) updateSyncIndicators("synced", "✅ متزامن مع config.js");
      })
      .catch(function () {
        // ignore
      });
  }

  function pushMetaToServer() {
    if (!serverSyncAvailable) return;
    fetch("/api/save-meta", {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify({
        clientId: clientId,
        settings: store.settings,
        departments: store.departments,
        users: store.users,
        auditLog: store.auditLog
      })
    }).catch(function () {
      // ignore
    });
  }

  function pushCaseToServer(caseObj) {
    if (!serverSyncAvailable || !caseObj) return;
    fetch("/api/save-case", {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify({
        clientId: clientId,
        caseData: caseObj
      })
    })
      .then(function (r) {
        if (r.status === 401) {
          promptPinAndRetry(function () {
            pushCaseToServer(caseObj);
          });
          return null;
        }
        return r.json();
      })
      .then(function (res) {
        if (res && res.ok) updateSyncIndicators("synced", "✅ متزامن مباشرة (مشاركة حية)");
      })
      .catch(function () {
        updateSyncIndicators("local", "⚠️ انقطع الاتصال بالسيرفر");
      });
  }

  function deleteCaseOnServer(caseId) {
    if (store.firebaseUrl && caseId) {
      fetch(buildFirebaseEndpoint("/cases/" + encodeURIComponent(caseId) + ".json"), {
        method: "DELETE"
      }).catch(function () {
        // ignore
      });
    }
    if (!serverSyncAvailable || !caseId) return;
    fetch("/api/delete-case", {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify({ clientId: clientId, caseId: caseId })
    }).catch(function () {
      // ignore
    });
  }

  // Firebase Cloud Sync (Cases + Users + Departments + Settings + Audit)
  var lastFirebaseCasesJson = "";
  var lastFirebaseMetaJson = "";
  var firebasePollTimer = null;

  var firebaseAuthToken = "";

  function buildFirebaseEndpoint(path) {
    var url = store.firebaseUrl + path;
    if (firebaseAuthToken) {
      url += (url.indexOf("?") !== -1 ? "&" : "?") + "auth=" + encodeURIComponent(firebaseAuthToken);
    }
    return url;
  }

  function tryFirebaseAuthSignIn(email, password) {
    var apiKey = store.settings && String(store.settings.firebaseApiKey || "").trim();
    if (!apiKey || !email || !password) return Promise.resolve(false);
    return fetch(
      "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" + encodeURIComponent(apiKey),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email, password: password, returnSecureToken: true })
      }
    )
      .then(function (r) {
        if (!r.ok) return null;
        return r.json();
      })
      .then(function (data) {
        if (data && data.idToken) {
          firebaseAuthToken = data.idToken;
          return true;
        }
        return false;
      })
      .catch(function () {
        return false;
      });
  }

  function pushCaseToFirebase(caseObj) {
    if (!store.firebaseUrl || !caseObj) return;
    var payload = JSON.parse(JSON.stringify(caseObj));
    payload._updatedBy = clientId;
    payload._updatedAt = Date.now();
    fetch(buildFirebaseEndpoint("/cases/" + encodeURIComponent(caseObj.id) + ".json"), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    })
      .then(function (r) {
        if (!r.ok) throw new Error("Firebase error");
        updateSyncIndicators("synced", "☁️ متزامن سحابياً (Firebase)");
      })
      .catch(function () {
        updateSyncIndicators("local", "⚠️ تعذر الحفظ في Firebase");
      });
  }

  function pushMetaToFirebase() {
    if (!store.firebaseUrl) return;
    var metaObj = {
      settings: store.settings,
      departments: store.departments,
      users: store.users,
      auditLog: (store.auditLog || []).slice(0, 250),
      updatedAt: Date.now()
    };
    fetch(buildFirebaseEndpoint("/meta.json"), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(metaObj)
    }).catch(function () {
      // ignore
    });
  }

  function pushAllCasesToFirebase() {
    if (!store.firebaseUrl) return;
    var map = {};
    store.cases.forEach(function (c) {
      var copy = JSON.parse(JSON.stringify(c));
      copy._updatedBy = clientId;
      copy._updatedAt = Date.now();
      map[c.id] = copy;
    });
    fetch(buildFirebaseEndpoint("/cases.json"), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(map)
    })
      .then(function (r) {
        if (r.ok) updateSyncIndicators("synced", "☁️ متزامن سحابياً (Firebase)");
      })
      .catch(function () {
        // ignore
      });
  }

  function pullMetaFromFirebase(isInitial) {
    if (!store.firebaseUrl) return Promise.resolve();
    return fetch(buildFirebaseEndpoint("/meta.json"), { cache: "no-store" })
      .then(function (r) {
        if (!r.ok) throw new Error("Meta read failed");
        return r.json();
      })
      .then(function (remoteMeta) {
        if (!remoteMeta) {
          if (isInitial) pushMetaToFirebase();
          return;
        }
        var raw = JSON.stringify(remoteMeta);
        if (raw === lastFirebaseMetaJson) return;
        lastFirebaseMetaJson = raw;

        if (remoteMeta.settings) store.settings = Object.assign(defaultSettings(), remoteMeta.settings);
        if (Array.isArray(remoteMeta.departments) && remoteMeta.departments.length) {
          store.departments = remoteMeta.departments;
        }
        ensureClosedDepartment();
        if (Array.isArray(remoteMeta.users) && remoteMeta.users.length) {
          store.users = remoteMeta.users.map(normalizeUser);
        }
        if (Array.isArray(remoteMeta.auditLog)) {
          store.auditLog = remoteMeta.auditLog;
        }

        // Refresh active session user permissions if still logged in
        if (currentUser) {
          var updatedSelf = store.users.find(function (u) {
            return u.id === currentUser.id;
          });
          if (!updatedSelf || !updatedSelf.active) {
            logoutUser("تم إيقاف هذا الحساب أو حذفه من الإدارة");
            return;
          }
          currentUser = updatedSelf;
          applySessionUI();
        }
        renderDepartmentSelectors();
        renderCaseManagers();
        renderAdminPanel();
      })
      .catch(function () {
        // ignore
      });
  }

  function pullCasesFromFirebase(isInitial) {
    if (!store.firebaseUrl) return Promise.resolve();
    return fetch(buildFirebaseEndpoint("/cases.json"), { cache: "no-store" })
      .then(function (r) {
        if (!r.ok) throw new Error("Firebase read failed");
        return r.json();
      })
      .then(function (remoteMap) {
        if (!remoteMap) {
          if (isInitial && store.cases.length) {
            pushAllCasesToFirebase();
          }
          return;
        }
        var rawJson = JSON.stringify(remoteMap);
        if (rawJson === lastFirebaseCasesJson) return;
        lastFirebaseCasesJson = rawJson;

        var incomingCases = Object.keys(remoteMap)
          .map(function (k) {
            return normalizeCase(remoteMap[k], 0);
          })
          .filter(function (c) {
            return c && c.id;
          });
        if (!incomingCases.length) return;

        var activeEl = document.activeElement;
        var isTyping = activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA");
        if (isTyping && !isInitial) return;

        store.cases = incomingCases;
        if (requestedCaseId && store.cases.some(function (c) { return c.id === requestedCaseId; })) {
          store.activeCaseId = requestedCaseId;
        }
        state = getActiveCase();
        if (state && !getSelectedPage()) selectedPageId = state.pages[0] ? state.pages[0].id : null;

        populateCoverInputs();
        renderPagesList();
        renderSelectedPageEditor();
        renderCaseManagers();
        if (state) {
          viewer.render(prepareCaseForViewer(state), !isInitial);
        }
        applyAccessToCurrentView();
        try {
          localStorage.setItem(STORE_KEY, JSON.stringify(store));
        } catch (e) {
          // ignore
        }
        updateSyncIndicators("synced", "☁️ متزامن سحابياً (Firebase)");
      })
      .catch(function () {
        if (isInitial) {
          updateSyncIndicators("local", "⚠️ تعذر الاتصال بـ Firebase");
        }
      });
  }

  function initFirebaseSync() {
    clearInterval(firebasePollTimer);
    var fbInput = document.getElementById("cfg-firebase-url");
    if (fbInput) fbInput.value = store.firebaseUrl || "";
    if (!store.firebaseUrl) return;
    updateSyncIndicators("synced", "☁️ جاري الاتصال بـ Firebase...");
    pullMetaFromFirebase(true).then(function () {
      evaluateAuthGate();
    });
    pullCasesFromFirebase(true);
    firebasePollTimer = setInterval(function () {
      if (!document.hidden) {
        pullMetaFromFirebase(false);
        pullCasesFromFirebase(false);
      }
    }, 8000);
  }

  function scheduleMetaSync() {
    saveStore(true);
    clearTimeout(metaSyncTimer);
    metaSyncTimer = setTimeout(function () {
      if (serverSyncAvailable) pushMetaToServer();
      if (store.firebaseUrl) pushMetaToFirebase();
    }, 250);
  }

  var lastEditAuditByCase = {};

  function scheduleServerSync() {
    if (!state) return;
    var cid = state.id;
    var now = Date.now();
    if (cid && (!lastEditAuditByCase[cid] || now - lastEditAuditByCase[cid] > 45000)) {
      lastEditAuditByCase[cid] = now;
      addAudit("تعديل بيانات أو محتوى القضية: " + (state.meta && state.meta.title ? state.meta.title : cid), "edits", state);
    }
    if (!serverSyncAvailable && !store.firebaseUrl) return;
    updateSyncIndicators("synced", "⏳ جاري حفظ التعديل للجميع...");
    clearTimeout(syncTimer);
    var activeCopy = JSON.parse(JSON.stringify(state));
    syncTimer = setTimeout(function () {
      if (serverSyncAvailable) pushCaseToServer(activeCopy);
      if (store.firebaseUrl) pushCaseToFirebase(activeCopy);
    }, 350);
  }

  function applyRemoteStoreFromServer() {
    fetch("/api/config", { cache: "no-store" })
      .then(function (r) {
        return r.json();
      })
      .then(function (remote) {
        if (!remote || !Array.isArray(remote.cases) || !remote.cases.length) return;
        store.settings = Object.assign(defaultSettings(), remote.settings || store.settings);
        if (Array.isArray(remote.departments) && remote.departments.length) store.departments = remote.departments;
        ensureClosedDepartment();
        if (Array.isArray(remote.users) && remote.users.length) store.users = remote.users.map(normalizeUser);
        if (Array.isArray(remote.auditLog)) store.auditLog = remote.auditLog;
        store.cases = remote.cases.map(normalizeCase);
        state = getActiveCase();
        if (state && !getSelectedPage()) selectedPageId = state.pages[0] ? state.pages[0].id : null;
        populateCoverInputs();
        renderDepartmentSelectors();
        renderPagesList();
        renderSelectedPageEditor();
        renderCaseManagers();
        renderAdminPanel();
        if (state) viewer.render(prepareCaseForViewer(state), true);
        applyAccessToCurrentView();
      })
      .catch(function () {
        // ignore
      });
  }

  function connectLiveEvents() {
    if (!isHttpMode || !window.EventSource || liveEventSource) return;
    try {
      liveEventSource = new EventSource("/api/events");
      liveEventSource.onmessage = function (ev) {
        try {
          var msg = JSON.parse(ev.data);
          if (!msg || msg.clientId === clientId) return;
          if (msg.type === "case-updated" && msg.caseData) {
            var incoming = normalizeCase(msg.caseData, 0);
            var idx = store.cases.findIndex(function (c) {
              return c.id === incoming.id;
            });
            if (idx !== -1) store.cases[idx] = incoming;
            else store.cases.unshift(incoming);

            if (state && incoming.id === state.id) {
              var activeEl = document.activeElement;
              var isTyping = activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA");
              if (!isTyping) {
                state = incoming;
                if (!getSelectedPage()) selectedPageId = state.pages[0] ? state.pages[0].id : null;
                populateCoverInputs();
                renderPagesList();
                renderSelectedPageEditor();
                viewer.render(prepareCaseForViewer(state), true);
                applyAccessToCurrentView();
                showToast("تم تحديث هذه القضية من مستخدم آخر 🔄");
              }
            } else {
              renderCaseManagers();
            }
          } else if (msg.type === "case-deleted" && msg.caseId) {
            store.cases = store.cases.filter(function (c) {
              return c.id !== msg.caseId;
            });
            state = getActiveCase();
            renderCaseManagers();
            if (state) viewer.render(prepareCaseForViewer(state), false);
          } else if (msg.type === "store-replaced" || msg.type === "meta-updated") {
            applyRemoteStoreFromServer();
          }
        } catch (err) {
          // ignore
        }
      };
    } catch (e) {
      // ignore
    }
  }

  function checkServerHealth() {
    if (!isHttpMode) {
      if (!store.firebaseUrl) {
        updateSyncIndicators("local", "💾 حفظ بالمتصفح (شغّل start.bat أو اربط Firebase)");
      }
      initFirebaseSync();
      return;
    }
    fetch("/api/health", { cache: "no-store" })
      .then(function (r) {
        return r.json();
      })
      .then(function (res) {
        if (res && res.ok) {
          serverSyncAvailable = true;
          serverRequiresPin = Boolean(res.requiresPin);
          updateSyncIndicators("synced", "✅ متزامن مباشرة (مشاركة حية)");
          connectLiveEvents();
          if (window.CASE_DOSSIER_CONFIG && window.CASE_DOSSIER_CONFIG.isInitialTemplate) {
            pushConfigToServer();
          }
        } else if (!store.firebaseUrl) {
          updateSyncIndicators("local", "💾 حفظ بالمتصفح فقط");
        }
        initFirebaseSync();
      })
      .catch(function () {
        serverSyncAvailable = false;
        if (!store.firebaseUrl) {
          updateSyncIndicators("local", "💾 حفظ بالمتصفح فقط");
        }
        initFirebaseSync();
      });
  }

  function saveStore(skipServerSync) {
    store.updatedAt = Date.now();
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(store));
      if (autosaveStatusEl) {
        var now = new Date();
        var hh = String(now.getHours()).padStart(2, "0");
        var mm = String(now.getMinutes()).padStart(2, "0");
        autosaveStatusEl.textContent =
          "محفوظ (" + store.cases.length + " قضايا • " + hh + ":" + mm + ")";
      }
    } catch (e) {
      if (autosaveStatusEl) {
        autosaveStatusEl.textContent = "مساحة المتصفح ممتلئة — اعتمد على السيرفر / التصدير";
      }
    }

    if (liveConfigPreviewEl) {
      liveConfigPreviewEl.value = buildConfigJsString(true);
    }

    if (!skipServerSync) {
      scheduleServerSync();
    }
  }

  // Initialize Viewer
  var viewer = window.DossierViewer.createViewer({
    shellEl: document.getElementById("viewer-shell"),
    bookEl: document.getElementById("dossier-book"),
    dotsEl: document.getElementById("page-dots"),
    statusEl: document.getElementById("spread-status"),
    prevBtn: document.getElementById("btn-prev-spread"),
    nextBtn: document.getElementById("btn-next-spread"),
    quickJumpEl: document.getElementById("quick-jump-select"),
    soundBtn: document.getElementById("btn-sound-toggle"),
    printEl: document.getElementById("print-container"),
    lightboxOverlay: document.getElementById("lightbox-overlay"),
    lightboxImg: document.getElementById("lightbox-img"),
    lightboxCaption: document.getElementById("lightbox-caption"),
    lightboxClose: document.getElementById("lightbox-close"),
    onEditPage: function (pageId) {
      if (!state || getCaseAccess(currentUser, state) === "view" || getCaseAccess(currentUser, state) === "none") {
        showToast("صلاحيتك على هذه القضية: عرض فقط 👁️");
        return;
      }
      selectedPageId = pageId;
      switchTab("pages");
      renderPagesList();
      renderSelectedPageEditor();
      viewer.jumpToPageId(pageId);
    }
  });

  function switchTab(target) {
    document.querySelectorAll(".editor-tab").forEach(function (t) {
      t.classList.toggle("active", t.getAttribute("data-tab") === target);
    });
    document.querySelectorAll(".editor-panel").forEach(function (p) {
      p.classList.toggle("active", p.id === "panel-" + target);
    });
  }

  // Biometric Audio Beep for Login Scanner
  function playScanBeep(success) {
    try {
      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      var ctx = new AudioCtx();
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = success ? 880 : 240;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + (success ? 0.14 : 0.22));
    } catch (e) {
      // ignore
    }
  }

  // Screen Routing (Departments -> Dept Cases -> Case Workspace / Admin / Config)
  var activeScreen = "departments";
  var activeDeptId = "general";

  function showScreen(screenName) {
    activeScreen = screenName;
    document.querySelectorAll(".portal-view").forEach(function (v) {
      v.classList.toggle("active", v.id === "view-" + screenName);
    });
    document.querySelectorAll("#portal-nav .nav-pill").forEach(function (btn) {
      var nav = btn.getAttribute("data-nav");
      var isActive =
        nav === screenName ||
        (nav === "departments" && (screenName === "dept-cases" || screenName === "case-workspace"));
      btn.classList.toggle("active", isActive);
    });
    if (screenName === "departments") {
      renderDepartmentsGrid();
    } else if (screenName === "dept-cases") {
      renderCaseManagers();
    } else if (screenName === "admin") {
      renderAdminPanel();
    } else if (screenName === "logs") {
      renderLogsView();
    } else if (screenName === "config") {
      if (liveConfigPreviewEl) liveConfigPreviewEl.value = buildConfigJsString(true);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  document.querySelectorAll("#portal-nav .nav-pill").forEach(function (btn) {
    btn.addEventListener("click", function () {
      showScreen(btn.getAttribute("data-nav"));
    });
  });

  document.getElementById("btn-back-to-depts").addEventListener("click", function () {
    showScreen("departments");
  });

  document.getElementById("btn-back-to-cases").addEventListener("click", function () {
    if (state && state.departmentId) activeDeptId = state.departmentId;
    showScreen("dept-cases");
  });

  // Auth Gate Logic
  var loginGateEl = document.getElementById("login-gate");
  var loginFormEl = document.getElementById("login-form");
  var loginUserInput = document.getElementById("login-username");
  var loginPassInput = document.getElementById("login-password");
  var loginErrorEl = document.getElementById("login-error");
  var fpBtnEl = document.getElementById("btn-login-submit");
  var fpBtnTextEl = document.getElementById("fp-btn-text");
  var sessionBadgeEl = document.getElementById("session-user-badge");
  var changeMyPwdBtnEl = document.getElementById("btn-change-my-password");
  var logoutBtnEl = document.getElementById("btn-logout");
  var navAdminBtnEl = document.getElementById("nav-btn-admin");
  var loginFailures = 0;
  var loginLockedUntil = 0;
  var lastActivityAt = Date.now();

  ["mousemove", "keydown", "click", "touchstart"].forEach(function (evtName) {
    document.addEventListener(
      evtName,
      function () {
        lastActivityAt = Date.now();
      },
      { passive: true }
    );
  });

  setInterval(function () {
    if (!currentUser || !store.settings || store.settings.requireLogin === false) return;
    if (requestedMode === "court" && store.settings.allowPublicCourtLinks !== false) return;
    var mins = Number(store.settings.sessionTimeoutMins);
    if (!mins || mins <= 0) return;
    if (Date.now() - lastActivityAt > mins * 60000) {
      addAudit("انتهاء مهلة الجلسة التلقائي");
      logoutUser("⏱️ انتهت مهلة الجلسة لعدم النشاط، يرجى تسجيل الدخول مجدداً.");
    }
  }, 30000);

  function applySessionUI() {
    var isAdmin = currentUser && currentUser.role === "admin";
    if (sessionBadgeEl) {
      if (currentUser && store.settings.requireLogin !== false) {
        sessionBadgeEl.style.display = "inline-flex";
        sessionBadgeEl.textContent = "👮 " + currentUser.displayName + " (" + currentUser.badge + ")";
      } else {
        sessionBadgeEl.style.display = "none";
      }
    }
    if (changeMyPwdBtnEl) {
      changeMyPwdBtnEl.style.display = currentUser && store.settings.requireLogin !== false ? "inline-flex" : "none";
    }
    if (logoutBtnEl) {
      logoutBtnEl.style.display = currentUser && store.settings.requireLogin !== false ? "inline-flex" : "none";
    }
    var navLogsBtnEl = document.getElementById("nav-btn-logs");
    if (navLogsBtnEl) {
      var showLogs = isAdmin || store.settings.requireLogin === false;
      navLogsBtnEl.style.display = showLogs ? "inline-flex" : "none";
    }
    if (navAdminBtnEl) {
      var showAdmin = isAdmin || store.settings.requireLogin === false;
      navAdminBtnEl.style.display = showAdmin ? "inline-flex" : "none";
    }
    var canCreate = !store.settings.requireLogin || (currentUser && (isAdmin || currentUser.canCreateCases));
    var canExport = !store.settings.requireLogin || (currentUser && (isAdmin || currentUser.canExport !== false));
    document.getElementById("btn-toolbar-new-case").style.display = canCreate ? "inline-flex" : "none";
    document.getElementById("btn-create-case").style.display = canCreate ? "inline-flex" : "none";
    document.getElementById("btn-dup-current-case").style.display = canCreate ? "inline-flex" : "none";
    document.getElementById("btn-export-court-html").style.display = canExport ? "inline-flex" : "none";
    document.getElementById("btn-export-netlify-index").style.display = canExport ? "inline-flex" : "none";
    document.getElementById("btn-export-pdf").style.display = canExport ? "inline-flex" : "none";
  }

  function logoutUser(reasonMsg) {
    currentUser = null;
    firebaseAuthToken = "";
    try {
      sessionStorage.removeItem(SESSION_USER_KEY);
    } catch (e) {
      // ignore
    }
    if (loginErrorEl) {
      if (reasonMsg) {
        loginErrorEl.textContent = reasonMsg;
        loginErrorEl.style.display = "block";
      } else {
        loginErrorEl.style.display = "none";
      }
    }
    evaluateAuthGate();
  }

  function evaluateAuthGate() {
    if (requestedMode === "court" && store.settings.allowPublicCourtLinks !== false) {
      if (loginGateEl) loginGateEl.style.display = "none";
      applySessionUI();
      return;
    }

    if (store.settings && store.settings.requireLogin === false) {
      if (!currentUser) currentUser = store.users[0] || defaultUsers()[0];
      if (loginGateEl) loginGateEl.style.display = "none";
      applySessionUI();
      refreshAfterAuth();
      return;
    }

    if (!currentUser) {
      try {
        var savedId = sessionStorage.getItem(SESSION_USER_KEY);
        if (savedId) {
          var found = store.users.find(function (u) {
            return u.id === savedId && u.active !== false;
          });
          if (found) currentUser = found;
        }
      } catch (e) {
        // ignore
      }
    }

    if (!currentUser) {
      if (loginGateEl) loginGateEl.style.display = "flex";
    } else {
      lastActivityAt = Date.now();
      if (loginGateEl) loginGateEl.style.display = "none";
      applySessionUI();
      refreshAfterAuth();
    }
  }

  function refreshAfterAuth() {
    state = getActiveCase();
    selectedPageId = state && state.pages[0] ? state.pages[0].id : null;
    renderDepartmentSelectors();
    renderDepartmentsGrid();
    populateCoverInputs();
    renderPagesList();
    renderSelectedPageEditor();
    renderCaseManagers();
    renderAdminPanel();
    if (state) {
      viewer.render(prepareCaseForViewer(state), false);
    }
    applyAccessToCurrentView();
  }

  if (loginFormEl) {
    loginFormEl.addEventListener("submit", function (e) {
      e.preventDefault();
      if (Date.now() < loginLockedUntil) {
        var rem = Math.ceil((loginLockedUntil - Date.now()) / 1000);
        if (loginErrorEl) {
          loginErrorEl.textContent = "⏳ تم قفل الدخول مؤقتاً لكثرة المحاولات. انتظر " + rem + " ثانية.";
          loginErrorEl.style.display = "block";
        }
        return;
      }

      var uname = (loginUserInput.value || "").trim().toLowerCase();
      var pwd = loginPassInput.value || "";
      if (loginErrorEl) loginErrorEl.style.display = "none";

      fpBtnEl.classList.add("scanning");
      fpBtnTextEl.textContent = "جاري مسح البصمة والتحقق...";

      setTimeout(function () {
        var matched = store.users.find(function (u) {
          return (u.username || "").toLowerCase() === uname && verifyPassword(pwd, u.passwordHash);
        });

        fpBtnEl.classList.remove("scanning");
        fpBtnTextEl.textContent = "مسح البصمة وتسجيل الدخول";

        if (!matched) {
          playScanBeep(false);
          loginFailures += 1;
          if (loginFailures >= 5) {
            loginLockedUntil = Date.now() + 30000;
            loginFailures = 0;
            loginErrorEl.textContent = "🔒 تم إيقاف الدخول 30 ثانية بعد 5 محاولات خاطئة.";
          } else {
            loginErrorEl.textContent =
              "❌ اسم المستخدم أو كلمة المرور غير صحيحة (محاولة " + loginFailures + " من 5)";
          }
          loginErrorEl.style.display = "block";
          return;
        }
        if (matched.active === false) {
          playScanBeep(false);
          loginErrorEl.textContent = "🚫 هذا الحساب موقوف من مسؤول النظام";
          loginErrorEl.style.display = "block";
          return;
        }

        loginFailures = 0;
        lastActivityAt = Date.now();
        // Transparently upgrade legacy unsalted hash to salted hash on login
        if (String(matched.passwordHash || "").indexOf("$") === -1) {
          matched.passwordHash = hashPassword(pwd);
          scheduleMetaSync();
        }

        if (store.settings && store.settings.firebaseApiKey) {
          var fbEmail =
            matched.firebaseEmail ||
            (matched.username.indexOf("@") !== -1 ? matched.username : matched.username + "@fivem-cases.local");
          tryFirebaseAuthSignIn(fbEmail, pwd).then(function (ok) {
            if (ok) {
              pullMetaFromFirebase(false);
              pullCasesFromFirebase(false);
            }
          });
        }

        playScanBeep(true);
        currentUser = matched;
        try {
          sessionStorage.setItem(SESSION_USER_KEY, matched.id);
        } catch (err) {
          // ignore
        }
        loginPassInput.value = "";
        loginGateEl.style.display = "none";
        applySessionUI();
        refreshAfterAuth();
        addAudit("تسجيل دخول ناجح");
        showToast("مرحباً " + matched.displayName + " ✅");
      }, 650);
    });
  }

  if (changeMyPwdBtnEl) {
    changeMyPwdBtnEl.addEventListener("click", function () {
      if (!currentUser) return;
      var oldPwd = prompt("أدخل كلمة المرور الحالية:");
      if (oldPwd === null) return;
      if (!verifyPassword(oldPwd, currentUser.passwordHash)) {
        alert("كلمة المرور الحالية غير صحيحة ❌");
        return;
      }
      var newPwd = prompt("أدخل كلمة المرور الجديدة (4 أحرف على الأقل):");
      if (newPwd === null) return;
      if (newPwd.length < 4) {
        alert("يجب أن لا تقل كلمة المرور عن 4 أحرف.");
        return;
      }
      var confirmPwd = prompt("تأكيد كلمة المرور الجديدة:");
      if (confirmPwd !== newPwd) {
        alert("كلمتا المرور غير متطابقتين.");
        return;
      }
      var idx = store.users.findIndex(function (u) {
        return u.id === currentUser.id;
      });
      var newHash = hashPassword(newPwd);
      currentUser.passwordHash = newHash;
      if (idx !== -1) store.users[idx].passwordHash = newHash;
      addAudit("تغيير كلمة المرور الشخصية");
      scheduleMetaSync();
      showToast("تم تغيير كلمة المرور وتشفيرها بنجاح ✅");
    });
  }

  if (logoutBtnEl) {
    logoutBtnEl.addEventListener("click", function () {
      addAudit("تسجيل خروج");
      logoutUser();
    });
  }

  // Access Enforcement on Active Case UI
  function applyAccessToCurrentView() {
    var panelCover = document.getElementById("panel-cover");
    var panelPages = document.getElementById("panel-pages");
    if (!state) return;

    var access = getCaseAccess(currentUser, state);
    var isReadOnly = access === "view" || access === "none";
    var isLockedForUser = Boolean(state.isLocked && (!currentUser || currentUser.role !== "admin"));
    var canMove =
      access === "manage" || (access === "edit" && currentUser && currentUser.canMoveCases);

    var lockBadgeEl = document.getElementById("workspace-lock-badge");
    var originLabel =
      state.lockedFromDeptName || (state.lockedFromDeptId ? getDeptObj(state.lockedFromDeptId).name : "");
    if (lockBadgeEl) {
      lockBadgeEl.style.display = state.isLocked ? "inline-flex" : "none";
      lockBadgeEl.textContent = originLabel ? "🔒 مغلقة (من: " + originLabel + ")" : "🔒 معتمدة ومغلقة";
    }
    var lockBtnEl = document.getElementById("btn-toggle-case-lock");
    if (lockBtnEl) {
      var isAdmin = currentUser && currentUser.role === "admin";
      lockBtnEl.style.display = isAdmin ? "inline-flex" : "none";
      lockBtnEl.textContent = state.isLocked ? "🔓 فك القفل وإرجاعها للقسم" : "🔒 قفل ونقل للقضايا المغلقة";
    }

    var noticeMsg = isLockedForUser
      ? "🔒 هذه القضية معتمدة ومغلقة نهائياً" +
        (originLabel ? " (مرسلة من قسم: " + originLabel + ")" : "") +
        " — للقراءة فقط (يفتحها مدير النظام فقط)"
      : "👁️ صلاحيتك على هذه القضية: عرض فقط (لا يمكنك التعديل)";

    if (panelCover) {
      var oldNotice = panelCover.querySelector(".read-only-notice");
      if (oldNotice) oldNotice.remove();
      if (isReadOnly) {
        var notice = document.createElement("div");
        notice.className = "read-only-notice" + (isLockedForUser ? " case-locked-notice" : "");
        notice.textContent = noticeMsg;
        panelCover.prepend(notice);
      }
      panelCover.querySelectorAll("input, select, textarea, button").forEach(function (el) {
        if (el.id === "meta-department") {
          el.disabled = isReadOnly || !canMove;
        } else {
          el.disabled = isReadOnly;
        }
      });
    }

    if (panelPages) {
      var oldNoticeP = panelPages.querySelector(".read-only-notice");
      if (oldNoticeP) oldNoticeP.remove();
      if (isReadOnly) {
        var noticeP = document.createElement("div");
        noticeP.className = "read-only-notice" + (isLockedForUser ? " case-locked-notice" : "");
        noticeP.textContent = noticeMsg;
        panelPages.prepend(noticeP);
      }
      panelPages.querySelectorAll("input, select, textarea, button").forEach(function (el) {
        if (el.id === "btn-undo-edit") return;
        el.disabled = isReadOnly;
      });
    }
  }

  // Departments Helpers
  function getDeptObj(deptId) {
    return (
      store.departments.find(function (d) {
        return d.id === deptId;
      }) || store.departments[0] || { id: "general", name: "القضايا العامة", icon: "📁", color: "#c59d5f" }
    );
  }

  function renderDepartmentSelectors() {
    var esc = window.DossierViewer.escapeHtml;
    var metaDeptEl = document.getElementById("meta-department");
    if (metaDeptEl) {
      metaDeptEl.innerHTML = store.departments
        .map(function (d) {
          return '<option value="' + esc(d.id) + '">' + esc(d.icon + " " + d.name) + "</option>";
        })
        .join("");
      if (state) metaDeptEl.value = state.departmentId || "general";
    }
    var metaAssignBox = document.getElementById("meta-assigned-users-box");
    if (metaAssignBox) {
      var selectedIds = getCaseAssignedIds(state);
      var activeUsers = (store.users || []).filter(function (u) {
        return u.active !== false;
      });
      if (!activeUsers.length) {
        metaAssignBox.innerHTML = '<span style="font-size:0.74rem;color:#9ba5b5;">لا يوجد مستخدمون نشطون</span>';
      } else {
        metaAssignBox.innerHTML = activeUsers
          .map(function (u) {
            var checked = selectedIds.indexOf(u.id) !== -1;
            return (
              '<label class="assigned-user-chip' +
              (checked ? " selected" : "") +
              '">' +
              '<input type="checkbox" data-assign-user="' +
              esc(u.id) +
              '"' +
              (checked ? " checked" : "") +
              " />" +
              "<span>" +
              esc(u.displayName + " (" + u.badge + ")") +
              "</span></label>"
            );
          })
          .join("");
      }
    }
  }

  var metaDeptEl = document.getElementById("meta-department");
  if (metaDeptEl) {
    metaDeptEl.addEventListener("change", function () {
      if (!state) return;
      var access = getCaseAccess(currentUser, state);
      var canMove = access === "manage" || (access === "edit" && currentUser && currentUser.canMoveCases);
      if (!canMove) {
        metaDeptEl.value = state.departmentId || "general";
        showToast("ليس لديك صلاحية نقل القضايا بين الأقسام 🚫");
        return;
      }
      var oldDept = getDeptObj(state.departmentId).name;
      state.departmentId = metaDeptEl.value;
      activeDeptId = state.departmentId;
      var newDept = getDeptObj(state.departmentId).name;
      addAudit("نقل قضية (" + (state.meta.caseNumber || "") + ") من " + oldDept + " إلى " + newDept, "cases", state);
      refreshAll(true);
      showToast("تم نقل القضية إلى: " + newDept + " ✅");
    });
  }

  var metaAssignBoxEl = document.getElementById("meta-assigned-users-box");
  if (metaAssignBoxEl) {
    metaAssignBoxEl.addEventListener("change", function (e) {
      if (!state || !e.target.hasAttribute("data-assign-user")) return;
      var checkedIds = [];
      metaAssignBoxEl.querySelectorAll("input[data-assign-user]:checked").forEach(function (cb) {
        checkedIds.push(cb.getAttribute("data-assign-user"));
      });
      state.assignedUserIds = checkedIds;
      state.assignedUserId = checkedIds[0] || "";
      var names = checkedIds
        .map(function (id) {
          var u = getAssignedUserObj(id);
          return u ? u.displayName : "";
        })
        .filter(Boolean);
      addAudit(
        "تحديث المحققين المشاركين (" +
          (state.meta.caseNumber || "") +
          "): " +
          (names.length ? names.join("، ") : "بدون تعيين"),
        "cases",
        state
      );
      renderDepartmentSelectors();
      refreshAll(true);
      showToast(names.length ? "تم إسناد القضية إلى: " + names.join("، ") + " 🎯" : "تم إلغاء تعيين المحققين");
    });
  }

  var toggleCaseLockBtn = document.getElementById("btn-toggle-case-lock");
  if (toggleCaseLockBtn) {
    toggleCaseLockBtn.addEventListener("click", function () {
      if (!state) return;
      if (!currentUser || currentUser.role !== "admin") {
        showToast("قفل القضايا وفتحها متاح لمدير النظام فقط 🚫");
        return;
      }
      state.isLocked = !state.isLocked;
      if (state.isLocked) {
        ensureClosedDepartment();
        if (state.departmentId !== "closed") {
          state.lockedFromDeptId = state.departmentId || "general";
          state.lockedFromDeptName = getDeptObj(state.lockedFromDeptId).name;
        } else if (!state.lockedFromDeptName && state.lockedFromDeptId) {
          state.lockedFromDeptName = getDeptObj(state.lockedFromDeptId).name;
        }
        state.departmentId = "closed";
        activeDeptId = "closed";
        state.lockedBy = currentUser.displayName;
        state.lockedAt = new Date().toLocaleString("ar-SA");
        var fromTxt = state.lockedFromDeptName ? " من قسم [" + state.lockedFromDeptName + "]" : "";
        addAudit("اعتماد وقفل القضية (" + (state.meta.caseNumber || "") + ") ونقلها" + fromTxt + " إلى القضايا المغلقة", "cases", state);
        scheduleMetaSync();
        showToast("🔒 تم قفل القضية ونقلها إلى قسم القضايا المغلقة");
      } else {
        var restoreId =
          state.lockedFromDeptId &&
          store.departments.some(function (d) {
            return d.id === state.lockedFromDeptId;
          })
            ? state.lockedFromDeptId
            : "general";
        var restoreName = getDeptObj(restoreId).name;
        state.departmentId = restoreId;
        activeDeptId = restoreId;
        state.lockedFromDeptId = "";
        state.lockedFromDeptName = "";
        state.lockedBy = "";
        state.lockedAt = "";
        addAudit("فك قفل القضية (" + (state.meta.caseNumber || "") + ") وإعادتها إلى قسم [" + restoreName + "]", "cases", state);
        showToast("🔓 تم فك قفل القضية وإعادتها إلى: " + restoreName);
      }
      renderDepartmentSelectors();
      refreshAll(true);
    });
  }

  // Screen 1: Departments Grid + Global Search + My Cases Filter
  var deptsGridEl = document.getElementById("departments-grid");
  var globalSearchEl = document.getElementById("global-case-search");
  var globalResultsEl = document.getElementById("global-search-results");
  var filterMyGlobalBtn = document.getElementById("btn-filter-my-cases");
  var filterMyDeptBtn = document.getElementById("btn-dept-my-cases");
  var myCasesOnly = false;

  function syncMyCasesButtons() {
    if (filterMyGlobalBtn) filterMyGlobalBtn.classList.toggle("active", myCasesOnly);
    if (filterMyDeptBtn) filterMyDeptBtn.classList.toggle("active", myCasesOnly);
  }

  function toggleMyCasesFilter() {
    myCasesOnly = !myCasesOnly;
    syncMyCasesButtons();
    renderDepartmentsGrid();
    renderCaseManagers();
  }

  if (filterMyGlobalBtn) filterMyGlobalBtn.addEventListener("click", toggleMyCasesFilter);
  if (filterMyDeptBtn) filterMyDeptBtn.addEventListener("click", toggleMyCasesFilter);

  function getAssignedUserObj(userId) {
    if (!userId) return null;
    return (store.users || []).find(function (u) {
      return u.id === userId;
    });
  }

  function renderCaseCardsHtml(casesList) {
    var esc = window.DossierViewer.escapeHtml;
    var canCreateAny =
      !store.settings.requireLogin || (currentUser && (currentUser.role === "admin" || currentUser.canCreateCases));

    return casesList
      .map(function (c) {
        var m = c.meta || {};
        var dept = getDeptObj(c.departmentId);
        var access = getCaseAccess(currentUser, c);
        var canDel = access === "manage" || (access === "edit" && currentUser && currentUser.canDeleteCases);
        var activeCls = state && c.id === state.id ? " active" : "";
        var accessTag = c.isLocked
          ? "🔒 معتمدة ومغلقة"
          : access === "view"
          ? "👁️ عرض فقط"
          : access === "edit"
          ? "✏️ تعديل"
          : "⚙️ إدارة كاملة";
        var assignedNames = getCaseAssignedIds(c)
          .map(function (id) {
            var u = getAssignedUserObj(id);
            return u ? u.displayName : "";
          })
          .filter(Boolean);
        var assignedTag = assignedNames.length
          ? '<span class="assigned-tag">🎯 ' +
            esc(assignedNames.slice(0, 2).join("، ") + (assignedNames.length > 2 ? " +" + (assignedNames.length - 2) : "")) +
            "</span>"
          : "";
        var lockBadge = c.isLocked ? '<span class="lock-status-pill">🔒 مغلقة</span>' : "";
        var originLabel = c.lockedFromDeptName || (c.lockedFromDeptId ? getDeptObj(c.lockedFromDeptId).name : "");
        var originTag =
          c.isLocked && originLabel
            ? '<span class="origin-dept-tag">📤 مرسلة من: ' + esc(originLabel) + "</span>"
            : "";

        return (
          '<div class="case-archive-card' +
          activeCls +
          '" data-open-case="' +
          esc(c.id) +
          '">' +
          '<div class="case-card-top">' +
          '<span class="case-card-num">' +
          esc(m.caseNumber || "CASE") +
          "</span>" +
          '<span class="case-dept-tag">' +
          esc(dept.icon + " " + dept.name) +
          "</span>" +
          originTag +
          assignedTag +
          lockBadge +
          (m.stamp ? '<span class="case-card-stamp">' + esc(m.stamp) + "</span>" : "") +
          "</div>" +
          '<div class="case-card-title">' +
          esc(m.title || "قضية بدون عنوان") +
          "</div>" +
          '<div class="case-card-meta">' +
          "<span>المتهم: " +
          esc(m.suspect || "—") +
          "</span>" +
          "<span>" +
          accessTag +
          " • " +
          (c.pages ? c.pages.length : 0) +
          " صفحات</span>" +
          "</div>" +
          '<div class="case-card-actions">' +
          '<button type="button" class="mini-btn mini-btn-gold" data-open-case="' +
          esc(c.id) +
          '">📖 فتح الملف</button>' +
          (canCreateAny
            ? '<button type="button" class="mini-btn" data-dup-case="' + esc(c.id) + '">📄 تكرار</button>'
            : "") +
          (canDel
            ? '<button type="button" class="mini-btn mini-btn-danger" data-del-case="' + esc(c.id) + '">🗑️ حذف</button>'
            : "") +
          "</div>" +
          "</div>"
        );
      })
      .join("");
  }

  function renderDepartmentsGrid() {
    var esc = window.DossierViewer.escapeHtml;
    var visibleAll = getVisibleCases();
    if (myCasesOnly && currentUser) {
      visibleAll = visibleAll.filter(function (c) {
        return isUserAssignedToCase(currentUser, c);
      });
    }

    if (globalSearchEl && globalResultsEl) {
      var q = (globalSearchEl.value || "").trim().toLowerCase();
      if (q || (myCasesOnly && currentUser)) {
        var hits = visibleAll.filter(function (c) {
          if (!q) return true;
          var m = c.meta || {};
          return (
            (m.caseNumber || "").toLowerCase().indexOf(q) !== -1 ||
            (m.title || "").toLowerCase().indexOf(q) !== -1 ||
            (m.suspect || "").toLowerCase().indexOf(q) !== -1 ||
            (m.officer || "").toLowerCase().indexOf(q) !== -1
          );
        });
        globalResultsEl.style.display = "grid";
        globalResultsEl.innerHTML = hits.length
          ? renderCaseCardsHtml(hits)
          : '<div style="color:#9ba5b5;padding:12px;">لا توجد قضايا مطابقة للتصفية الحالية.</div>';
      } else {
        globalResultsEl.style.display = "none";
      }
    }

    if (!deptsGridEl) return;
    var allowedDepts = store.departments.filter(function (d) {
      return getDeptAccess(currentUser, d.id) !== "none";
    });

    if (!allowedDepts.length) {
      deptsGridEl.innerHTML =
        '<div style="color:#fde047;padding:24px;border:1px dashed rgba(234,179,8,0.45);border-radius:12px;text-align:center;grid-column:1/-1;">لا توجد أقسام مصرح لك بالدخول إليها حالياً. تواصل مع مسؤول النظام لمنحك الصلاحيات.</div>';
      return;
    }

    deptsGridEl.innerHTML = allowedDepts
      .map(function (d) {
        var count = visibleAll.filter(function (c) {
          return (c.departmentId || "general") === d.id;
        }).length;
        var acc = getDeptAccess(currentUser, d.id);
        var accLabel = acc === "view" ? "👁️ عرض فقط" : acc === "edit" ? "✏️ تعديل" : "⚙️ إدارة كاملة";
        return (
          '<div class="dept-card" style="--dept-color:' +
          esc(d.color || "#c59d5f") +
          ';" data-enter-dept="' +
          esc(d.id) +
          '">' +
          '<div class="dept-card-head">' +
          '<div class="dept-card-icon">' +
          esc(d.icon || "📁") +
          "</div>" +
          '<span class="dept-card-perm">' +
          accLabel +
          "</span>" +
          "</div>" +
          '<div class="dept-card-title">' +
          esc(d.name) +
          "</div>" +
          '<div class="dept-card-foot">' +
          "<span>" +
          count +
          " ملفات قضايا</span>" +
          '<span class="dept-card-cta">دخول للقسم ←</span>' +
          "</div>" +
          "</div>"
        );
      })
      .join("");
  }

  if (deptsGridEl) {
    deptsGridEl.addEventListener("click", function (e) {
      var card = e.target.closest("[data-enter-dept]");
      if (!card) return;
      activeDeptId = card.getAttribute("data-enter-dept");
      showScreen("dept-cases");
    });
  }

  if (globalSearchEl) {
    globalSearchEl.addEventListener("input", renderDepartmentsGrid);
  }

  // Screen 2: Cases inside Active Department
  var casesArchiveEl = document.getElementById("cases-archive-list");
  var casesSearchEl = document.getElementById("cases-search-input");
  var casesTotalCountEl = document.getElementById("cases-total-count");
  var deptScreenTitleEl = document.getElementById("dept-screen-title");
  var closedFiltersGroupEl = document.getElementById("closed-dept-filters");
  var closedOriginSelectEl = document.getElementById("filter-closed-origin-dept");
  var closedStatusSelectEl = document.getElementById("filter-closed-suspect-status");
  var resetClosedFiltersBtnEl = document.getElementById("btn-reset-closed-filters");
  var closedOriginFilter = "all";
  var closedStatusFilter = "all";

  if (closedOriginSelectEl) {
    closedOriginSelectEl.addEventListener("change", function (e) {
      closedOriginFilter = e.target.value || "all";
      renderCaseManagers();
    });
  }
  if (closedStatusSelectEl) {
    closedStatusSelectEl.addEventListener("change", function (e) {
      closedStatusFilter = e.target.value || "all";
      renderCaseManagers();
    });
  }
  if (resetClosedFiltersBtnEl) {
    resetClosedFiltersBtnEl.addEventListener("click", function () {
      closedOriginFilter = "all";
      closedStatusFilter = "all";
      if (closedOriginSelectEl) closedOriginSelectEl.value = "all";
      if (closedStatusSelectEl) closedStatusSelectEl.value = "all";
      if (casesSearchEl) casesSearchEl.value = "";
      renderCaseManagers();
    });
  }

  function renderCaseManagers() {
    var esc = window.DossierViewer.escapeHtml;
    var visible = getVisibleCases();
    renderDepartmentSelectors();
    if (activeScreen === "departments") renderDepartmentsGrid();

    var dept = getDeptObj(activeDeptId);
    if (deptScreenTitleEl) {
      deptScreenTitleEl.textContent = dept.icon + " " + dept.name;
    }

    var inDept = visible.filter(function (c) {
      if ((c.departmentId || "general") !== activeDeptId) return false;
      if (myCasesOnly && currentUser && !isUserAssignedToCase(currentUser, c)) return false;
      return true;
    });

    var isClosedDept = activeDeptId === "closed";
    if (closedFiltersGroupEl) {
      closedFiltersGroupEl.style.display = isClosedDept ? "flex" : "none";
    }
    if (isClosedDept && closedOriginSelectEl) {
      var originMap = {};
      (store.departments || []).forEach(function (d) {
        if (d.id !== "closed") originMap[d.id] = (d.icon || "📁") + " " + d.name;
      });
      inDept.forEach(function (c) {
        if (c.lockedFromDeptId && !originMap[c.lockedFromDeptId]) {
          originMap[c.lockedFromDeptId] = "📁 " + (c.lockedFromDeptName || c.lockedFromDeptId);
        }
      });
      var optsHtml = '<option value="all">📤 كل الأقسام المرسِلة</option>';
      Object.keys(originMap).forEach(function (oid) {
        optsHtml += '<option value="' + esc(oid) + '">' + esc(originMap[oid]) + "</option>";
      });
      closedOriginSelectEl.innerHTML = optsHtml;
      if (closedOriginFilter !== "all" && !originMap[closedOriginFilter]) {
        closedOriginFilter = "all";
      }
      closedOriginSelectEl.value = closedOriginFilter;
    }
    if (resetClosedFiltersBtnEl) {
      var hasActiveClosedFilter =
        isClosedDept &&
        (closedOriginFilter !== "all" ||
          closedStatusFilter !== "all" ||
          Boolean(casesSearchEl && casesSearchEl.value.trim()));
      resetClosedFiltersBtnEl.style.display = hasActiveClosedFilter ? "inline-flex" : "none";
    }

    if (state) {
      var wsNum = document.getElementById("workspace-case-num");
      var wsTitle = document.getElementById("workspace-case-title");
      if (wsNum) wsNum.textContent = state.meta.caseNumber || "CASE";
      if (wsTitle) wsTitle.textContent = state.meta.title || "ملف القضية";
    }

    if (!casesArchiveEl) return;

    var q = (casesSearchEl ? casesSearchEl.value : "").trim().toLowerCase();
    var filtered = inDept.filter(function (c) {
      var m = c.meta || {};
      if (isClosedDept) {
        if (closedOriginFilter !== "all") {
          var originId = c.lockedFromDeptId || "";
          if (originId !== closedOriginFilter) return false;
        }
        if (closedStatusFilter !== "all") {
          var st = m.suspectStatus || "قيد التحقيق";
          if (st !== closedStatusFilter) return false;
        }
      }
      if (!q) return true;
      return (
        (m.caseNumber || "").toLowerCase().indexOf(q) !== -1 ||
        (m.title || "").toLowerCase().indexOf(q) !== -1 ||
        (m.suspect || "").toLowerCase().indexOf(q) !== -1 ||
        (m.officer || "").toLowerCase().indexOf(q) !== -1
      );
    });

    if (casesTotalCountEl) {
      casesTotalCountEl.textContent =
        filtered.length === inDept.length ? String(inDept.length) : filtered.length + " / " + inDept.length;
    }

    if (!filtered.length) {
      casesArchiveEl.innerHTML =
        '<div style="color:#9ba5b5;font-size:0.9rem;padding:28px;text-align:center;grid-column:1/-1;border:1px dashed rgba(255,255,255,0.12);border-radius:12px;">' +
        (isClosedDept && inDept.length
          ? "لا توجد قضايا مغلقة مطابقة لعوامل التصفية المختارة."
          : 'لا توجد قضايا في هذا القسم حالياً. اضغط "+ قضية جديدة بهذا القسم" للبدء.') +
        "</div>";
      return;
    }

    casesArchiveEl.innerHTML = renderCaseCardsHtml(filtered);
  }

  function refreshAll(preserveBookPosition, skipServerSync) {
    saveStore(skipServerSync);
    renderCaseManagers();
    if (state) {
      viewer.render(prepareCaseForViewer(state), preserveBookPosition);
      document.getElementById("banner-case-num").textContent = state.meta.caseNumber || "CASE";
      document.getElementById("banner-case-title").textContent = state.meta.title || "ملف تحقيق قضائي";
    }
    applyAccessToCurrentView();
  }

  function switchToCase(caseId, shouldSyncServer) {
    var target = store.cases.find(function (c) {
      return c.id === caseId;
    });
    if (!target) return;
    if (getCaseAccess(currentUser, target) === "none") {
      showToast("ليس لديك صلاحية فتح هذه القضية 🚫");
      return;
    }
    store.activeCaseId = target.id;
    state = target;
    activeDeptId = target.departmentId || "general";
    selectedPageId = state.pages[0] ? state.pages[0].id : null;
    populateCoverInputs();
    renderPagesList();
    renderSelectedPageEditor();
    refreshAll(false, !shouldSyncServer);
  }

  function openCaseWorkspace(caseId) {
    switchToCase(caseId, false);
    showScreen("case-workspace");
  }

  function createNewCase(deptOverride) {
    if (store.settings.requireLogin !== false && currentUser && currentUser.role !== "admin" && !currentUser.canCreateCases) {
      showToast("ليس لديك صلاحية إنشاء قضايا جديدة 🚫");
      return;
    }
    var tplSel = document.getElementById("select-case-template");
    var tplKey = tplSel ? tplSel.value : "full-criminal";
    var targetDept = deptOverride || (activeScreen === "dept-cases" ? activeDeptId : "general");
    var newCase = createCaseFromTemplate(tplKey, store.cases.length + 1, targetDept);
    store.cases.unshift(newCase);
    addAudit("إنشاء قضية جديدة (" + newCase.meta.caseNumber + ")");
    switchToCase(newCase.id, true);
    showScreen("case-workspace");
    showToast("تم إنشاء ملف القضية بالقالب المختار ✅");
  }

  function duplicateCaseById(caseId) {
    var src = store.cases.find(function (c) {
      return c.id === caseId;
    });
    if (!src) return;
    var copy = JSON.parse(JSON.stringify(src));
    copy.id = uid("case");
    copy.isLocked = false;
    copy.lockedBy = "";
    copy.lockedAt = "";
    copy.lockedFromDeptId = "";
    copy.lockedFromDeptName = "";
    if (copy.departmentId === "closed") copy.departmentId = src.lockedFromDeptId || "general";
    copy.meta.caseNumber = (copy.meta.caseNumber || "CASE") + "-COPY";
    copy.meta.title = (copy.meta.title || "قضية") + " (نسخة)";
    (copy.pages || []).forEach(function (p) {
      p.id = uid("pg");
      (p.blocks || []).forEach(function (b) {
        b.id = uid("blk");
      });
    });
    store.cases.unshift(copy);
    addAudit("تكرار قضية (" + (src.meta.caseNumber || "") + ")");
    switchToCase(copy.id, true);
    showScreen("case-workspace");
    showToast("تم تكرار ملف القضية ✅");
  }

  function deleteCaseById(caseId) {
    if (store.cases.length <= 1) {
      alert("يجب أن يبقى ملف قضية واحد على الأقل.");
      return;
    }
    var target = store.cases.find(function (c) {
      return c.id === caseId;
    });
    if (!target) return;
    var access = getCaseAccess(currentUser, target);
    var canDel = access === "manage" || (access === "edit" && currentUser && currentUser.canDeleteCases);
    if (!canDel) {
      showToast("ليس لديك صلاحية حذف هذه القضية 🚫");
      return;
    }
    if (!confirm("هل تريد حذف ملف القضية (" + ((target && target.meta.caseNumber) || "") + ") نهائياً؟")) return;
    store.cases = store.cases.filter(function (c) {
      return c.id !== caseId;
    });
    addAudit("حذف قضية (" + ((target.meta && target.meta.caseNumber) || "") + ")");
    deleteCaseOnServer(caseId);
    state = getActiveCase() || store.cases[0];
    store.activeCaseId = state.id;
    switchToCase(store.activeCaseId, false);
    showToast("تم حذف ملف القضية");
  }

  if (casesSearchEl) {
    casesSearchEl.addEventListener("input", renderCaseManagers);
  }
  document.getElementById("btn-toolbar-new-case").addEventListener("click", function () {
    createNewCase("general");
  });
  document.getElementById("btn-create-case").addEventListener("click", function () {
    createNewCase(activeDeptId);
  });
  document.getElementById("btn-dup-current-case").addEventListener("click", function () {
    if (state) duplicateCaseById(state.id);
  });

  function bindCaseCardClicks(containerEl) {
    if (!containerEl) return;
    containerEl.addEventListener("click", function (e) {
      var dupBtn = e.target.closest("[data-dup-case]");
      if (dupBtn) {
        e.stopPropagation();
        duplicateCaseById(dupBtn.getAttribute("data-dup-case"));
        return;
      }
      var delBtn = e.target.closest("[data-del-case]");
      if (delBtn) {
        e.stopPropagation();
        deleteCaseById(delBtn.getAttribute("data-del-case"));
        return;
      }
      var card = e.target.closest("[data-open-case]");
      if (card) {
        openCaseWorkspace(card.getAttribute("data-open-case"));
      }
    });
  }

  bindCaseCardClicks(casesArchiveEl);
  bindCaseCardClicks(globalResultsEl);

  // Compress uploaded images via Canvas
  function compressImageFile(file, maxSize, quality) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = reject;
      reader.onload = function (ev) {
        var img = new Image();
        img.onerror = reject;
        img.onload = function () {
          var w = img.width;
          var h = img.height;
          if (w > maxSize || h > maxSize) {
            if (w >= h) {
              h = Math.round((h * maxSize) / w);
              w = maxSize;
            } else {
              w = Math.round((w * maxSize) / h);
              h = maxSize;
            }
          }
          var canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          var dataUrl = canvas.toDataURL("image/jpeg", quality);
          resolve(dataUrl);
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // Cover Fields & Labels Binding
  var metaBindings = [
    ["meta-agency", "agency"],
    ["meta-case-number", "caseNumber"],
    ["meta-stamp", "stamp"],
    ["meta-title", "title"],
    ["meta-subtitle", "subtitle"],
    ["meta-suspect", "suspect"],
    ["meta-suspect-id", "suspectId"],
    ["meta-suspect-status", "suspectStatus"],
    ["meta-suspect-photo", "suspectPhoto"],
    ["meta-officer", "officer"],
    ["meta-date", "date"],
    ["meta-court", "court"],
    ["meta-logo", "logo"],
    ["meta-theme", "theme"],
    ["meta-watermark", "watermark"]
  ];

  var labelKeys = ["suspect", "suspectId", "officer", "date", "court", "caseNumber"];

  function readDomLabels() {
    var out = {};
    labelKeys.forEach(function (k) {
      var el = document.querySelector('[data-label-for="' + k + '"]');
      if (el) out[k] = el.textContent.trim();
    });
    return out;
  }

  var initialDomLabels = readDomLabels();

  function syncLabelsToDom(labelsObj) {
    labelKeys.forEach(function (k) {
      var val = (labelsObj && labelsObj[k]) || initialDomLabels[k] || "";
      var domLbl = document.querySelector('[data-label-for="' + k + '"]');
      if (domLbl && val) domLbl.textContent = val;
      var inp = document.getElementById("lbl-" + k);
      if (inp) inp.value = val;
    });
  }

  function renderSuspectRapSheetAlert() {
    var box = document.getElementById("suspect-rap-alert");
    if (!box || !state) return;
    var esc = window.DossierViewer.escapeHtml;
    var priors = getSuspectPriorCases(state);
    if (!priors.length) {
      box.style.display = "none";
      box.innerHTML = "";
      return;
    }
    var btnsHtml = priors
      .map(function (c) {
        var canOpen = getCaseAccess(currentUser, c) !== "none";
        var label = (c.meta.caseNumber || "CASE") + " — " + (c.meta.title || "");
        if (!canOpen) {
          return (
            '<span class="rap-jump-btn" style="opacity:0.55;cursor:not-allowed;">🔒 ' +
            esc(label) +
            " (محجوب)</span>"
          );
        }
        return (
          '<button type="button" class="rap-jump-btn" data-rap-open-case="' +
          esc(c.id) +
          '">📁 ' +
          esc(label) +
          "</button>"
        );
      })
      .join("");
    box.innerHTML =
      '<div class="rap-alert-title"><span>⚠️ ملف سوابق المتهم: تم رصد ' +
      priors.length +
      ' قضية مرتبطة</span></div>' +
      '<div class="rap-links-row">' +
      btnsHtml +
      "</div>";
    box.style.display = "flex";
  }

  var rapAlertBoxEl = document.getElementById("suspect-rap-alert");
  if (rapAlertBoxEl) {
    rapAlertBoxEl.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-rap-open-case]");
      if (!btn) return;
      openCaseWorkspace(btn.getAttribute("data-rap-open-case"));
    });
  }

  function populateCoverInputs() {
    if (!state) return;
    if (!state.meta.labels) {
      state.meta.labels = Object.assign({}, initialDomLabels);
    }
    metaBindings.forEach(function (pair) {
      var el = document.getElementById(pair[0]);
      if (!el) return;
      var val = state.meta[pair[1]] || "";
      if (pair[1] === "suspectPhoto" && typeof val === "string" && val.indexOf("data:") === 0) {
        el.value = "[صورة متهم مرفوعة]";
      } else {
        el.value = val;
      }
    });
    var deptSel = document.getElementById("meta-department");
    if (deptSel) deptSel.value = state.departmentId || "general";
    syncLabelsToDom(state.meta.labels);
    renderSuspectRapSheetAlert();
  }

  metaBindings.forEach(function (pair) {
    var el = document.getElementById(pair[0]);
    if (!el) return;
    var evt = el.tagName === "SELECT" ? "change" : "input";
    el.addEventListener(evt, function () {
      if (!state) return;
      if (pair[1] === "suspectPhoto" && el.value.indexOf("[صورة متهم") === 0) return;
      state.meta[pair[1]] = el.value;
      if (pair[1] === "suspect" || pair[1] === "suspectId") {
        renderSuspectRapSheetAlert();
      }
      refreshAll(true);
    });
  });

  var suspectPhotoUploadEl = document.getElementById("input-suspect-photo-upload");
  if (suspectPhotoUploadEl) {
    suspectPhotoUploadEl.addEventListener("change", function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file || !state) return;
      compressImageFile(file, 420, 0.85).then(function (dataUrl) {
        state.meta.suspectPhoto = dataUrl;
        var inp = document.getElementById("meta-suspect-photo");
        if (inp) inp.value = "[صورة متهم مرفوعة]";
        refreshAll(true);
        showToast("تم رفع صورة المتهم (Mugshot) ✅");
      });
      e.target.value = "";
    });
  }

  labelKeys.forEach(function (k) {
    var inp = document.getElementById("lbl-" + k);
    if (!inp) return;
    inp.addEventListener("input", function () {
      if (!state) return;
      if (!state.meta.labels) state.meta.labels = Object.assign({}, initialDomLabels);
      state.meta.labels[k] = inp.value;
      var domLbl = document.querySelector('[data-label-for="' + k + '"]');
      if (domLbl) domLbl.textContent = inp.value || initialDomLabels[k] || "";
      refreshAll(true);
    });
  });

  document.getElementById("input-logo-upload").addEventListener("change", function (e) {
    var file = e.target.files && e.target.files[0];
    if (!file || !state) return;
    compressImageFile(file, 512, 0.85).then(function (dataUrl) {
      state.meta.logo = dataUrl;
      document.getElementById("meta-logo").value = dataUrl;
      refreshAll(true);
    });
    e.target.value = "";
  });

  // Tabs switching
  document.querySelectorAll(".editor-tab").forEach(function (tabBtn) {
    tabBtn.addEventListener("click", function () {
      var target = tabBtn.getAttribute("data-tab");
      switchTab(target);
      if (target === "cover") {
        viewer.goToSheet(0);
      } else if (target === "pages" && selectedPageId) {
        viewer.jumpToPageId(selectedPageId);
      } else if (target === "admin") {
        renderAdminPanel();
      }
    });
  });

  // Pages List & Block Editor
  var pagesListEl = document.getElementById("editor-pages-list");
  var pageEditorEl = document.getElementById("selected-page-editor");

  function getSelectedPage() {
    if (!state) return null;
    return state.pages.find(function (p) {
      return p.id === selectedPageId;
    });
  }

  function renderPagesList() {
    var esc = window.DossierViewer.escapeHtml;
    if (!state || !state.pages.length) {
      pagesListEl.innerHTML =
        '<div style="color:#9ba5b5;font-size:0.8rem;padding:8px;">لا توجد صفحات بعد. اضغط "+ إضافة".</div>';
      return;
    }

    pagesListEl.innerHTML = state.pages
      .map(function (p, idx) {
        var activeClass = p.id === selectedPageId ? " active" : "";
        return (
          '<div class="page-list-item' +
          activeClass +
          '" data-select-page="' +
          esc(p.id) +
          '">' +
          '<span class="page-list-item-name">' +
          (idx + 1) +
          ". " +
          esc(p.title || "صفحة بدون عنوان") +
          "</span>" +
          '<div class="page-list-item-actions">' +
          '<button type="button" class="icon-sq-btn" data-dup-page="' +
          idx +
          '" title="تكرار الصفحة">📄</button>' +
          '<button type="button" class="icon-sq-btn" data-move-page="' +
          idx +
          '" data-dir="-1" title="لأعلى">↑</button>' +
          '<button type="button" class="icon-sq-btn" data-move-page="' +
          idx +
          '" data-dir="1" title="لأسفل">↓</button>' +
          '<button type="button" class="icon-sq-btn del" data-del-page="' +
          idx +
          '" title="حذف الصفحة">✕</button>' +
          "</div>" +
          "</div>"
        );
      })
      .join("");
  }

  function renderSelectedPageEditor() {
    var esc = window.DossierViewer.escapeHtml;
    var page = getSelectedPage();
    if (!page) {
      pageEditorEl.innerHTML =
        '<div style="color:#9ba5b5;font-size:0.82rem;">اختر صفحة من القائمة أعلاه لتعديل محتواها.</div>';
      return;
    }

    var blocksHtml = (page.blocks || [])
      .map(function (b, bIdx) {
        var typeLabels = {
          text: "📝 نص / محضر",
          kv: "📋 جدول معلومات",
          image: "🖼️ صورة دليل",
          links: "🔗 روابط قابلة للنقر",
          quote: "💬 شهادة / اقتباس",
          custody: "🔗 سلسلة حيازة الدليل",
          signature: "✍️ توقيع رقمي يدوي",
          /* Optional Module #13: Financial Trace */
          finance: "💰 سجل تحريات مالي وأصول"
        };

        var inner = "";

        if (b.type === "text") {
          inner =
            '<div class="form-group"><label>عنوان فرعي (اختياري)</label>' +
            '<input type="text" data-blk-idx="' +
            bIdx +
            '" data-blk-field="title" value="' +
            esc(b.title || "") +
            '" placeholder="مثال: تفاصيل الواقعة" /></div>' +
            '<div class="form-group"><label>النص (الروابط بداخله تصبح قابلة للنقر تلقائياً)</label>' +
            '<textarea data-blk-idx="' +
            bIdx +
            '" data-blk-field="content" placeholder="اكتب النص أو الصق معلومات القضية...">' +
            esc(b.content || "") +
            "</textarea></div>";
        } else if (b.type === "quote") {
          inner =
            '<div class="form-group"><label>صاحب الإفادة / الشاهد</label>' +
            '<input type="text" data-blk-idx="' +
            bIdx +
            '" data-blk-field="speaker" value="' +
            esc(b.speaker || "") +
            '" placeholder="اسم الشاهد أو المتهم" /></div>' +
            '<div class="form-group"><label>نص الشهادة / الاعتراف</label>' +
            '<textarea data-blk-idx="' +
            bIdx +
            '" data-blk-field="content">' +
            esc(b.content || "") +
            "</textarea></div>";
        } else if (b.type === "image") {
          inner =
            '<div class="form-row">' +
            '<div class="form-group"><label>وسم الدليل</label><input type="text" data-blk-idx="' +
            bIdx +
            '" data-blk-field="tag" value="' +
            esc(b.tag || "") +
            '" placeholder="دليل #01" /></div>' +
            '<div class="form-group"><label>وصف الصورة</label><input type="text" data-blk-idx="' +
            bIdx +
            '" data-blk-field="caption" value="' +
            esc(b.caption || "") +
            '" placeholder="لقطة من الموقع" /></div>' +
            "</div>" +
            '<div class="form-group"><label>رابط الصورة أو رفع من الجهاز</label>' +
            '<div class="inline-upload-row">' +
            '<input type="text" data-blk-idx="' +
            bIdx +
            '" data-blk-field="src" value="' +
            esc(b.src && b.src.startsWith("data:") ? "[صورة مرفوعة ومضمّنة في الملف]" : b.src || "") +
            '" placeholder="https://... أو ارفع صورة" />' +
            '<label class="mini-btn mini-btn-gold">رفع صورة<input type="file" accept="image/*" hidden data-upload-blk="' +
            bIdx +
            '" /></label>' +
            "</div></div>";
        } else if (b.type === "kv") {
          var kvRows = (b.items || [])
            .map(function (item, iIdx) {
              return (
                '<div class="sub-item-grid">' +
                '<input type="text" data-kv-blk="' +
                bIdx +
                '" data-kv-idx="' +
                iIdx +
                '" data-kv-field="label" value="' +
                esc(item.label || "") +
                '" placeholder="العنوان" />' +
                '<input type="text" data-kv-blk="' +
                bIdx +
                '" data-kv-idx="' +
                iIdx +
                '" data-kv-field="value" value="' +
                esc(item.value || "") +
                '" placeholder="القيمة" />' +
                '<button type="button" class="row-del-btn" data-del-kv="' +
                bIdx +
                ":" +
                iIdx +
                '" title="حذف هذا البند">حذف</button>' +
                "</div>"
              );
            })
            .join("");
          inner =
            '<div class="form-group"><label>عنوان الجدول (اختياري)</label>' +
            '<input type="text" data-blk-idx="' +
            bIdx +
            '" data-blk-field="title" value="' +
            esc(b.title || "") +
            '" /></div>' +
            kvRows +
            '<button type="button" class="mini-btn" data-add-kv="' +
            bIdx +
            '">+ إضافة حقل بيانات</button>';
        } else if (b.type === "links") {
          var lnkRows = (b.links || [])
            .map(function (lnk, lIdx) {
              return (
                '<div class="sub-item-row">' +
                '<div class="sub-item-grid">' +
                '<input type="text" data-lnk-blk="' +
                bIdx +
                '" data-lnk-idx="' +
                lIdx +
                '" data-lnk-field="label" value="' +
                esc(lnk.label || "") +
                '" placeholder="اسم الرابط (مثال: مقطع الهروب)" />' +
                '<input type="text" data-lnk-blk="' +
                bIdx +
                '" data-lnk-idx="' +
                lIdx +
                '" data-lnk-field="kind" value="' +
                esc(lnk.kind || "") +
                '" placeholder="النوع: فيديو / مستند" />' +
                '<button type="button" class="row-del-btn" data-del-lnk="' +
                bIdx +
                ":" +
                lIdx +
                '" title="حذف هذا الرابط">حذف</button>' +
                "</div>" +
                '<div class="inline-upload-row">' +
                '<input type="url" dir="ltr" data-lnk-blk="' +
                bIdx +
                '" data-lnk-idx="' +
                lIdx +
                '" data-lnk-field="url" value="' +
                esc(lnk.url || "") +
                '" placeholder="https://medal.tv/..." />' +
                '<button type="button" class="icon-sq-btn" data-test-lnk="' +
                bIdx +
                ":" +
                lIdx +
                '" title="تجربة فتح الرابط">↗</button>' +
                "</div>" +
                "</div>"
              );
            })
            .join("");
          inner =
            '<div class="form-group"><label>عنوان قسم الروابط</label>' +
            '<input type="text" data-blk-idx="' +
            bIdx +
            '" data-blk-field="title" value="' +
            esc(b.title || "") +
            '" /></div>' +
            lnkRows +
            '<button type="button" class="mini-btn mini-btn-gold" data-add-lnk="' +
            bIdx +
            '">+ إضافة رابط جديد</button>';
        } else if (b.type === "custody" || b.type === "finance") {
          var isFin = b.type === "finance";
          var fieldSpecs = isFin
            ? [
                ["asset", "نوع الأصل / التحويل"],
                ["account", "الحساب / اللوحة / الموقع"],
                ["amount", "القيمة / المبلغ"],
                ["owner", "المالك / المستفيد"],
                ["status", "الحالة / الإجراء"]
              ]
            : [
                ["item", "الدليل / السلاح"],
                ["datetime", "التاريخ والوقت"],
                ["from", "المُسلِّم"],
                ["to", "المُستلِم"],
                ["note", "ملاحظة / الختم"]
              ];
          var tableRowsHtml = (b.rows || [])
            .map(function (r, rIdx) {
              var inputsHtml = fieldSpecs
                .map(function (sp) {
                  return (
                    '<input type="text" data-row-blk="' +
                    bIdx +
                    '" data-row-idx="' +
                    rIdx +
                    '" data-row-field="' +
                    sp[0] +
                    '" value="' +
                    esc(r[sp[0]] || "") +
                    '" placeholder="' +
                    sp[1] +
                    '" />'
                  );
                })
                .join("");
              return (
                '<div class="custody-row-grid">' +
                inputsHtml +
                '<button type="button" class="row-del-btn" data-del-row="' +
                bIdx +
                ":" +
                rIdx +
                '">حذف السطر</button></div>'
              );
            })
            .join("");
          inner =
            '<div class="form-group"><label>' +
            (isFin ? "عنوان سجل التحريات المالية" : "عنوان سجل الحيازة") +
            '</label><input type="text" data-blk-idx="' +
            bIdx +
            '" data-blk-field="title" value="' +
            esc(b.title || (isFin ? "الحسابات والممتلكات المرصودة" : "سلسلة حيازة الأدلة")) +
            '" /></div>' +
            tableRowsHtml +
            '<button type="button" class="mini-btn" data-add-row="' +
            bIdx +
            '">' +
            (isFin ? "+ إضافة أصل / تحويل مالي" : "+ إضافة حركة استلام / تسليم") +
            "</button>";
        } else if (b.type === "signature") {
          inner =
            '<div class="form-row">' +
            '<div class="form-group"><label>اسم الموقّع</label>' +
            '<input type="text" data-blk-idx="' + bIdx + '" data-blk-field="signerName" value="' + esc(b.signerName || "") + '" placeholder="اسم المحقق أو القاضي" /></div>' +
            '<div class="form-group"><label>الصفة / الرتبة</label>' +
            '<input type="text" data-blk-idx="' + bIdx + '" data-blk-field="signerRole" value="' + esc(b.signerRole || "") + '" placeholder="محقق جنائي أول" /></div>' +
            "</div>" +
            '<div class="signature-canvas-wrap">' +
            '<canvas class="signature-canvas" width="320" height="110" data-sig-canvas="' + bIdx + '"></canvas>' +
            "</div>" +
            '<div class="inline-upload-row" style="justify-content:space-between;margin-top:4px;">' +
            '<button type="button" class="mini-btn" data-sig-clear="' + bIdx + '">🧹 مسح اللوحة</button>' +
            '<button type="button" class="mini-btn mini-btn-gold" data-sig-save="' + bIdx + '">✍️ اعتماد التوقيع بالصفحة</button>' +
            "</div>" +
            (b.signedAt ? '<div style="font-size:0.7rem;color:#86efac;">✅ موقع بتاريخ: ' + esc(b.signedAt) + "</div>" : "");
        }

        var justAddedCls = b.id === lastAddedBlockId ? " just-added" : "";
        return (
          '<div class="block-editor-card' +
          justAddedCls +
          '" data-block-card-id="' +
          esc(b.id) +
          '">' +
          '<div class="block-editor-head">' +
          '<span class="block-editor-type">' +
          (typeLabels[b.type] || b.type) +
          "</span>" +
          '<div class="page-list-item-actions">' +
          '<button type="button" class="icon-sq-btn" data-move-blk="' +
          bIdx +
          '" data-dir="-1" title="تحريك لأعلى">↑</button>' +
          '<button type="button" class="icon-sq-btn" data-move-blk="' +
          bIdx +
          '" data-dir="1" title="تحريك لأسفل">↓</button>' +
          '<button type="button" class="blk-del-btn" data-del-blk="' +
          bIdx +
          '" title="حذف هذا القسم بالكامل">🗑️ حذف القسم</button>' +
          "</div></div>" +
          inner +
          "</div>"
        );
      })
      .join("");

    pageEditorEl.innerHTML =
      '<div class="active-page-banner">' +
      '<span class="active-page-banner-title">الصفحة الحالية: ' +
      esc(page.title || "بدون عنوان") +
      "</span>" +
      '<button type="button" class="blk-del-btn" data-delete-active-page="1">🗑️ حذف هذه الصفحة</button>' +
      "</div>" +
      '<div class="form-group"><label>عنوان الصفحة</label>' +
      '<input type="text" id="pg-field-title" value="' +
      esc(page.title || "") +
      '" /></div>' +
      '<div class="form-row">' +
      '<div class="form-group"><label>التصنيف</label><input type="text" id="pg-field-category" value="' +
      esc(page.category || "") +
      '" placeholder="محضر / أدلة" /></div>' +
      '<div class="form-group"><label>ختم الصفحة (اختياري)</label><input type="text" id="pg-field-stamp" value="' +
      esc(page.stamp || "") +
      '" placeholder="سري / معتمد" /></div>' +
      "</div>" +
      '<div class="form-group"><label>لون ختم الصفحة</label>' +
      '<select id="pg-field-stamp-color">' +
      '<option value="red"' +
      (page.stampColor === "red" ? " selected" : "") +
      ">أحمر رسمي</option>" +
      '<option value="blue"' +
      (page.stampColor === "blue" ? " selected" : "") +
      ">أزرق قضائي</option>" +
      '<option value="green"' +
      (page.stampColor === "green" ? " selected" : "") +
      ">أخضر معتمد</option>" +
      "</select></div>" +
      '<div class="add-block-bar">' +
      '<button type="button" class="mini-btn" data-add-blk="text">+ نص</button>' +
      '<button type="button" class="mini-btn" data-add-blk="kv">+ جدول بيانات</button>' +
      '<button type="button" class="mini-btn mini-btn-gold" data-add-blk="image">+ صورة دليل</button>' +
      '<button type="button" class="mini-btn mini-btn-gold" data-add-blk="links">+ روابط قابلة للنقر</button>' +
      '<button type="button" class="mini-btn" data-add-blk="quote">+ شهادة / اقتباس</button>' +
      '<button type="button" class="mini-btn" data-add-blk="custody">+ سلسلة حيازة</button>' +
      '<button type="button" class="mini-btn" data-add-blk="signature">+ توقيع يدوي</button>' +
      '<button type="button" class="mini-btn" data-add-blk="finance">+ تعقّب مالي/أصول</button>' +
      "</div>" +
      blocksHtml;

    if (lastAddedBlockId) {
      var newCard = pageEditorEl.querySelector('[data-block-card-id="' + lastAddedBlockId + '"]');
      if (newCard && newCard.scrollIntoView) {
        newCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      lastAddedBlockId = null;
    }

    initSignatureCanvases(page);
    applyAccessToCurrentView();
  }

  function initSignatureCanvases(page) {
    if (!page || !pageEditorEl) return;
    pageEditorEl.querySelectorAll("canvas[data-sig-canvas]").forEach(function (canvas) {
      var bIdx = Number(canvas.getAttribute("data-sig-canvas"));
      var blk = page.blocks && page.blocks[bIdx];
      var ctx = canvas.getContext("2d");
      ctx.lineWidth = 2.4;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#111827";

      if (blk && blk.dataUrl) {
        var existingImg = new Image();
        existingImg.onload = function () {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(existingImg, 0, 0, canvas.width, canvas.height);
        };
        existingImg.src = blk.dataUrl;
      }

      var drawing = false;
      function getCoords(ev) {
        var rect = canvas.getBoundingClientRect();
        var clientX = ev.touches ? ev.touches[0].clientX : ev.clientX;
        var clientY = ev.touches ? ev.touches[0].clientY : ev.clientY;
        return {
          x: ((clientX - rect.left) * canvas.width) / rect.width,
          y: ((clientY - rect.top) * canvas.height) / rect.height
        };
      }
      function startDraw(ev) {
        ev.preventDefault();
        drawing = true;
        var pt = getCoords(ev);
        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y);
      }
      function moveDraw(ev) {
        if (!drawing) return;
        ev.preventDefault();
        var pt = getCoords(ev);
        ctx.lineTo(pt.x, pt.y);
        ctx.stroke();
      }
      function stopDraw() {
        drawing = false;
      }
      canvas.addEventListener("mousedown", startDraw);
      canvas.addEventListener("mousemove", moveDraw);
      window.addEventListener("mouseup", stopDraw);
      canvas.addEventListener("touchstart", startDraw, { passive: false });
      canvas.addEventListener("touchmove", moveDraw, { passive: false });
      canvas.addEventListener("touchend", stopDraw);
    });
  }

  function buildPageFromTemplate(tplKey, pageNum) {
    if (tplKey === "incident") {
      return {
        id: uid("pg"),
        title: "محضر ضبط ميداني #" + pageNum,
        category: "محضر ضبط",
        stamp: "سري",
        stampColor: "red",
        blocks: [
          {
            id: uid("blk"),
            type: "kv",
            title: "بيانات الضبط",
            items: [
              { label: "موقع الضبط", value: "لوس سانتوس" },
              { label: "توقيت البلاغ", value: "00:00" },
              { label: "المركبة / اللوحة", value: "—" },
              { label: "الحالة الميدانية", value: "موقوف" }
            ]
          },
          { id: uid("blk"), type: "text", title: "شرح الواقعة", content: "تفاصيل عملية الرصد والضبط..." }
        ]
      };
    }
    if (tplKey === "evidence") {
      return {
        id: uid("pg"),
        title: "مرفقات الأدلة والروابط #" + pageNum,
        category: "أدلة رقمية",
        stamp: "EVIDENCE",
        stampColor: "blue",
        blocks: [
          {
            id: uid("blk"),
            type: "links",
            title: "روابط التسجيلات والمستندات",
            links: [{ label: "تسجيل الكاميرا (Medal / YouTube)", url: "https://", kind: "فيديو" }]
          },
          { id: uid("blk"), type: "image", tag: "دليل مرئي", caption: "لقطة من الواقعة (ارفع صورة أو الصقها بـ Ctrl+V)", src: "" }
        ]
      };
    }
    if (tplKey === "interrogation") {
      return {
        id: uid("pg"),
        title: "محضر استجواب وشهادة #" + pageNum,
        category: "استجواب",
        stamp: "معتمد",
        stampColor: "green",
        blocks: [
          { id: uid("blk"), type: "quote", speaker: "إفادة الشاهد / المتهم", content: "نص الإفادة أو الاعتراف..." },
          { id: uid("blk"), type: "text", title: "ملاحظات المحقق", content: "ملاحظات جلسة الاستجواب..." }
        ]
      };
    }
    if (tplKey === "indictment") {
      return {
        id: uid("pg"),
        title: "لائحة الاتهام والمطالبة #" + pageNum,
        category: "لائحة اتهام",
        stamp: "إحالة للمحكمة",
        stampColor: "red",
        blocks: [
          {
            id: uid("blk"),
            type: "kv",
            title: "التهم المنسوبة",
            items: [
              { label: "التهمة الأولى", value: "—" },
              { label: "التهمة الثانية", value: "—" },
              { label: "المطالبة القضائية", value: "—" }
            ]
          },
          { id: uid("blk"), type: "text", title: "الطلب الختامي من المحكمة", content: "نلتمس من عدالة المحكمة..." }
        ]
      };
    }
    if (tplKey === "surveillance") {
      return {
        id: uid("pg"),
        title: "تقرير مراقبة وتحري سري #" + pageNum,
        category: "تحري سري",
        stamp: "TOP SECRET",
        stampColor: "red",
        blocks: [
          {
            id: uid("blk"),
            type: "kv",
            title: "إحداثيات ورصد الهدف",
            items: [
              { label: "الهدف المرصود", value: "—" },
              { label: "نقطة الرصد", value: "—" },
              { label: "مدة المراقبة", value: "—" },
              { label: "درجة الخطورة", value: "عالية" }
            ]
          },
          { id: uid("blk"), type: "text", title: "النتائج والمشاهدات", content: "تفاصيل التحركات المرصودة..." }
        ]
      };
    }
    if (tplKey === "seized-items") {
      return {
        id: uid("pg"),
        title: "محضر جرد المضبوطات #" + pageNum,
        category: "مضبوطات",
        stamp: "دليل مادي",
        stampColor: "blue",
        blocks: [
          {
            id: uid("blk"),
            type: "kv",
            title: "قائمة المضبوطات والأحراز",
            items: [
              { label: "حرز #01", value: "سلاح / ذخيرة / جهاز" },
              { label: "حرز #02", value: "مبالغ مالية / مواد ممنوعة" },
              { label: "رقم مستودع الحفظ", value: "EV-BOX-01" }
            ]
          },
          { id: uid("blk"), type: "image", tag: "صورة الأحراز", caption: "تصوير المضبوطات بعد التحريز", src: "" }
        ]
      };
    }
    if (tplKey === "medical-forensic") {
      return {
        id: uid("pg"),
        title: "تقرير المعمل الجنائي / الطبي #" + pageNum,
        category: "تقرير فني",
        stamp: "مختبر جنائي",
        stampColor: "green",
        blocks: [
          {
            id: uid("blk"),
            type: "kv",
            title: "نتائج الفحص المخبري",
            items: [
              { label: "الطبيب / الخبير", value: "—" },
              { label: "نوع الفحص", value: "بصمات / مقذوفات / تقرير طبي" },
              { label: "النتيجة", value: "مطابق بنسبة عالية" }
            ]
          },
          { id: uid("blk"), type: "text", title: "التوصيف الفني", content: "خلاصة الفحص والمطابقة..." }
        ]
      };
    }
    if (tplKey === "court-verdict") {
      return {
        id: uid("pg"),
        title: "محضر جلسة ومنطوق الحكم #" + pageNum,
        category: "حكم قضائي",
        stamp: "حكم نهائي",
        stampColor: "green",
        blocks: [
          {
            id: uid("blk"),
            type: "kv",
            title: "بيانات الجلسة القضائية",
            items: [
              { label: "رئيس الجلسة", value: "القاضي / —" },
              { label: "الحكم الصادر", value: "—" },
              { label: "الغرامة / المدة", value: "—" }
            ]
          },
          { id: uid("blk"), type: "quote", speaker: "منطوق الحكم", content: "حكمت المحكمة حضورياً..." }
        ]
      };
    }
    /* Optional Module #13: Financial Trace */
    if (tplKey === "financial-trace") {
      return {
        id: uid("pg"),
        title: "تقرير التحريات المالية والأصول #" + pageNum,
        category: "تحري مالي",
        stamp: "سري مالي",
        stampColor: "blue",
        blocks: [
          {
            id: uid("blk"),
            type: "finance",
            title: "الحسابات والممتلكات المرصودة",
            rows: [
              { asset: "حساب بنكي جاري", account: "IBAN / #00124", amount: "$250,000", owner: "المتهم الرئيسي", status: "مجمد مؤقتاً" },
              { asset: "مركبة فارهة / عقار", account: "لوحة: — / الحي: —", amount: "$180,000", owner: "شركة واجهة", status: "تحت الرصد" }
            ]
          },
          { id: uid("blk"), type: "text", title: "الربط والتحليل المالي", content: "تفاصيل مصادر الأموال والتحويلات المشبوهة..." }
        ]
      };
    }
    return {
      id: uid("pg"),
      title: "صفحة جديدة #" + pageNum,
      category: "محضر",
      stamp: "",
      stampColor: "red",
      blocks: [{ id: uid("blk"), type: "text", title: "تفاصيل", content: "اكتب تفاصيل ومعلومات هذه الصفحة هنا..." }]
    };
  }

  function deletePageByIndex(dIdx) {
    if (!state || dIdx < 0 || dIdx >= state.pages.length) return;
    pushUndo();
    if (state.pages.length <= 1) {
      if (!confirm("هذه آخر صفحة بالملف. هل تريد تفريغها وإعادتها كصفحة جديدة؟")) {
        undoStack.pop();
        updateUndoButton();
        return;
      }
      var fresh = buildPageFromTemplate("blank", 1);
      state.pages[0] = fresh;
      selectedPageId = fresh.id;
      renderPagesList();
      renderSelectedPageEditor();
      refreshAll(true);
      viewer.jumpToPageId(fresh.id);
      showToast("تم تفريغ الصفحة (يمكنك التراجع بـ ↩️ تراجع)");
      return;
    }
    state.pages.splice(dIdx, 1);
    if (!getSelectedPage()) {
      selectedPageId = state.pages[Math.min(dIdx, state.pages.length - 1)].id;
    }
    renderPagesList();
    renderSelectedPageEditor();
    refreshAll(true);
    if (selectedPageId) viewer.jumpToPageId(selectedPageId);
    showToast("تم حذف الصفحة (يمكنك التراجع بـ ↩️ تراجع)");
  }

  // Page List Events
  document.getElementById("btn-add-page").addEventListener("click", function () {
    if (!state) return;
    pushUndo();
    var tplSelect = document.getElementById("select-page-template");
    var tplKey = tplSelect ? tplSelect.value : "blank";
    var newPage = buildPageFromTemplate(tplKey, state.pages.length + 1);
    state.pages.push(newPage);
    selectedPageId = newPage.id;
    renderPagesList();
    renderSelectedPageEditor();
    refreshAll(true);
    viewer.jumpToPageId(newPage.id);
    showToast("تمت إضافة الصفحة ✅ (↩️ تراجع لإلغائها)");
  });

  pagesListEl.addEventListener("click", function (e) {
    if (!state) return;
    var dupBtn = e.target.closest("[data-dup-page]");
    if (dupBtn) {
      e.stopPropagation();
      pushUndo();
      var srcIdx = Number(dupBtn.getAttribute("data-dup-page"));
      var copy = JSON.parse(JSON.stringify(state.pages[srcIdx]));
      copy.id = uid("pg");
      copy.title = (copy.title || "صفحة") + " (نسخة)";
      (copy.blocks || []).forEach(function (b) {
        b.id = uid("blk");
      });
      state.pages.splice(srcIdx + 1, 0, copy);
      selectedPageId = copy.id;
      renderPagesList();
      renderSelectedPageEditor();
      refreshAll(true);
      viewer.jumpToPageId(copy.id);
      showToast("تم تكرار الصفحة ✅");
      return;
    }

    var moveBtn = e.target.closest("[data-move-page]");
    if (moveBtn) {
      e.stopPropagation();
      var idx = Number(moveBtn.getAttribute("data-move-page"));
      var dir = Number(moveBtn.getAttribute("data-dir"));
      var target = idx + dir;
      if (target >= 0 && target < state.pages.length) {
        pushUndo();
        var tmp = state.pages[idx];
        state.pages[idx] = state.pages[target];
        state.pages[target] = tmp;
        renderPagesList();
        refreshAll(true);
      }
      return;
    }

    var delBtn = e.target.closest("[data-del-page]");
    if (delBtn) {
      e.stopPropagation();
      deletePageByIndex(Number(delBtn.getAttribute("data-del-page")));
      return;
    }

    var row = e.target.closest("[data-select-page]");
    if (row) {
      selectedPageId = row.getAttribute("data-select-page");
      renderPagesList();
      renderSelectedPageEditor();
      viewer.jumpToPageId(selectedPageId);
    }
  });

  // Selected Page Editor Events
  pageEditorEl.addEventListener("input", function (e) {
    var page = getSelectedPage();
    if (!page) return;
    var el = e.target;

    if (el.id === "pg-field-title") {
      page.title = el.value;
      renderPagesList();
      refreshAll(true);
      return;
    }
    if (el.id === "pg-field-category") {
      page.category = el.value;
      refreshAll(true);
      return;
    }
    if (el.id === "pg-field-stamp") {
      page.stamp = el.value;
      refreshAll(true);
      return;
    }
    if (el.id === "pg-field-stamp-color") {
      page.stampColor = el.value;
      refreshAll(true);
      return;
    }

    if (el.hasAttribute("data-blk-idx")) {
      var bIdx = Number(el.getAttribute("data-blk-idx"));
      var field = el.getAttribute("data-blk-field");
      if (page.blocks[bIdx]) {
        if (field === "src" && el.value.indexOf("[صورة مرفوعة") === 0) return;
        page.blocks[bIdx][field] = el.value;
        refreshAll(true);
      }
      return;
    }

    if (el.hasAttribute("data-kv-blk")) {
      var kb = Number(el.getAttribute("data-kv-blk"));
      var ki = Number(el.getAttribute("data-kv-idx"));
      var kf = el.getAttribute("data-kv-field");
      if (page.blocks[kb] && page.blocks[kb].items[ki]) {
        page.blocks[kb].items[ki][kf] = el.value;
        refreshAll(true);
      }
      return;
    }

    if (el.hasAttribute("data-lnk-blk")) {
      var lb = Number(el.getAttribute("data-lnk-blk"));
      var li = Number(el.getAttribute("data-lnk-idx"));
      var lf = el.getAttribute("data-lnk-field");
      if (page.blocks[lb] && page.blocks[lb].links[li]) {
        page.blocks[lb].links[li][lf] = el.value;
        refreshAll(true);
      }
      return;
    }

    if (el.hasAttribute("data-row-blk")) {
      var rb = Number(el.getAttribute("data-row-blk"));
      var ri = Number(el.getAttribute("data-row-idx"));
      var rf = el.getAttribute("data-row-field");
      if (page.blocks[rb] && page.blocks[rb].rows && page.blocks[rb].rows[ri]) {
        page.blocks[rb].rows[ri][rf] = el.value;
        refreshAll(true);
      }
    }
  });

  pageEditorEl.addEventListener("change", function (e) {
    var page = getSelectedPage();
    if (!page) return;
    var el = e.target;

    if (el.id === "pg-field-stamp-color") {
      page.stampColor = el.value;
      refreshAll(true);
      return;
    }

    if (el.hasAttribute("data-upload-blk")) {
      var bIdx = Number(el.getAttribute("data-upload-blk"));
      var file = el.files && el.files[0];
      if (!file || !page.blocks[bIdx]) return;
      compressImageFile(file, 1400, 0.82).then(function (dataUrl) {
        pushUndo();
        page.blocks[bIdx].src = dataUrl;
        renderSelectedPageEditor();
        refreshAll(true);
      });
    }
  });

  pageEditorEl.addEventListener("click", function (e) {
    var page = getSelectedPage();
    if (!page) return;

    if (e.target.closest("[data-delete-active-page]")) {
      var activeIdx = state.pages.findIndex(function (p) {
        return p.id === page.id;
      });
      deletePageByIndex(activeIdx);
      return;
    }

    var addBlkBtn = e.target.closest("[data-add-blk]");
    if (addBlkBtn) {
      pushUndo();
      var type = addBlkBtn.getAttribute("data-add-blk");
      var newBlock = { id: uid("blk"), type: type };
      if (type === "text") {
        newBlock.title = "فقرة جديدة";
        newBlock.content = "";
      } else if (type === "kv") {
        newBlock.title = "بيانات";
        newBlock.items = [{ label: "البند", value: "القيمة" }];
      } else if (type === "image") {
        newBlock.tag = "دليل مرئي";
        newBlock.caption = "وصف الصورة";
        newBlock.src = "";
      } else if (type === "links") {
        newBlock.title = "روابط الأدلة";
        newBlock.links = [{ label: "رابط الدليل", url: "https://", kind: "فيديو" }];
      } else if (type === "quote") {
        newBlock.speaker = "اسم المتحدث";
        newBlock.content = "";
      } else if (type === "custody") {
        newBlock.title = "سجل سلسلة حيازة المضبوطات";
        newBlock.rows = [
          {
            item: "سلاح / دليل #01",
            from: "ضابط الضبط",
            to: "أمين مستودع الأدلة",
            datetime: new Date().toISOString().slice(0, 16).replace("T", " "),
            note: "مختوم ومغلف"
          }
        ];
      /* Optional Module #13: Financial Trace */
      } else if (type === "finance") {
        newBlock.title = "الحسابات والممتلكات المرصودة";
        newBlock.rows = [
          {
            asset: "حساب بنكي / مركبة / عقار",
            account: "IBAN / لوحة",
            amount: "$0",
            owner: "المتهم",
            status: "تحت الرصد"
          }
        ];
      } else if (type === "signature") {
        newBlock.signerName = currentUser ? currentUser.displayName : "ضابط التحقيق";
        newBlock.signerRole = currentUser ? currentUser.badge : "محقق";
        newBlock.dataUrl = "";
        newBlock.signedAt = "";
      }
      page.blocks.push(newBlock);
      lastAddedBlockId = newBlock.id;
      renderSelectedPageEditor();
      refreshAll(true);
      showToast("تمت إضافة القسم (اضغط ↩️ تراجع لإلغائه)");
      return;
    }

    var addRowBtn = e.target.closest("[data-add-row]");
    if (addRowBtn) {
      pushUndo();
      var acIdx = Number(addRowBtn.getAttribute("data-add-row"));
      var blkTarget = page.blocks[acIdx];
      blkTarget.rows = blkTarget.rows || [];
      blkTarget.rows.push(
        blkTarget.type === "finance"
          ? { asset: "", account: "", amount: "", owner: "", status: "" }
          : {
              item: "",
              from: "",
              to: "",
              datetime: new Date().toISOString().slice(0, 16).replace("T", " "),
              note: ""
            }
      );
      renderSelectedPageEditor();
      refreshAll(true);
      return;
    }

    var delRowBtn = e.target.closest("[data-del-row]");
    if (delRowBtn) {
      pushUndo();
      var partsRow = delRowBtn.getAttribute("data-del-row").split(":");
      page.blocks[Number(partsRow[0])].rows.splice(Number(partsRow[1]), 1);
      renderSelectedPageEditor();
      refreshAll(true);
      return;
    }

    var sigClearBtn = e.target.closest("[data-sig-clear]");
    if (sigClearBtn) {
      var scIdx = Number(sigClearBtn.getAttribute("data-sig-clear"));
      var cvsClr = pageEditorEl.querySelector('canvas[data-sig-canvas="' + scIdx + '"]');
      if (cvsClr) {
        cvsClr.getContext("2d").clearRect(0, 0, cvsClr.width, cvsClr.height);
      }
      if (page.blocks[scIdx]) {
        pushUndo();
        page.blocks[scIdx].dataUrl = "";
        page.blocks[scIdx].signedAt = "";
        renderSelectedPageEditor();
        refreshAll(true);
        showToast("تم مسح التوقيع");
      }
      return;
    }

    var sigSaveBtn = e.target.closest("[data-sig-save]");
    if (sigSaveBtn) {
      var ssIdx = Number(sigSaveBtn.getAttribute("data-sig-save"));
      var cvsSave = pageEditorEl.querySelector('canvas[data-sig-canvas="' + ssIdx + '"]');
      if (cvsSave && page.blocks[ssIdx]) {
        pushUndo();
        page.blocks[ssIdx].dataUrl = cvsSave.toDataURL("image/png");
        page.blocks[ssIdx].signedAt = new Date().toLocaleString("ar-SA");
        addAudit("اعتماد توقيع رقمي في صفحة: " + (page.title || ""));
        renderSelectedPageEditor();
        refreshAll(true);
        showToast("تم اعتماد التوقيع وإدراجه في الصفحة ✍️✅");
      }
      return;
    }

    var moveBlk = e.target.closest("[data-move-blk]");
    if (moveBlk) {
      var bIdx = Number(moveBlk.getAttribute("data-move-blk"));
      var dir = Number(moveBlk.getAttribute("data-dir"));
      var target = bIdx + dir;
      if (target >= 0 && target < page.blocks.length) {
        pushUndo();
        var tmp = page.blocks[bIdx];
        page.blocks[bIdx] = page.blocks[target];
        page.blocks[target] = tmp;
        renderSelectedPageEditor();
        refreshAll(true);
      }
      return;
    }

    var delBlk = e.target.closest("[data-del-blk]");
    if (delBlk) {
      pushUndo();
      var dbIdx = Number(delBlk.getAttribute("data-del-blk"));
      page.blocks.splice(dbIdx, 1);
      renderSelectedPageEditor();
      refreshAll(true);
      showToast("تم حذف القسم (↩️ تراجع للاسترجاع)");
      return;
    }

    var addKv = e.target.closest("[data-add-kv]");
    if (addKv) {
      pushUndo();
      var akIdx = Number(addKv.getAttribute("data-add-kv"));
      page.blocks[akIdx].items.push({ label: "", value: "" });
      renderSelectedPageEditor();
      refreshAll(true);
      return;
    }

    var delKv = e.target.closest("[data-del-kv]");
    if (delKv) {
      pushUndo();
      var partsKv = delKv.getAttribute("data-del-kv").split(":");
      page.blocks[Number(partsKv[0])].items.splice(Number(partsKv[1]), 1);
      renderSelectedPageEditor();
      refreshAll(true);
      return;
    }

    var addLnk = e.target.closest("[data-add-lnk]");
    if (addLnk) {
      pushUndo();
      var alIdx = Number(addLnk.getAttribute("data-add-lnk"));
      page.blocks[alIdx].links.push({ label: "", url: "https://", kind: "رابط" });
      renderSelectedPageEditor();
      refreshAll(true);
      return;
    }

    var delLnk = e.target.closest("[data-del-lnk]");
    if (delLnk) {
      pushUndo();
      var partsLnk = delLnk.getAttribute("data-del-lnk").split(":");
      page.blocks[Number(partsLnk[0])].links.splice(Number(partsLnk[1]), 1);
      renderSelectedPageEditor();
      refreshAll(true);
      showToast("تم حذف الرابط");
      return;
    }

    var testLnk = e.target.closest("[data-test-lnk]");
    if (testLnk) {
      var partsTest = testLnk.getAttribute("data-test-lnk").split(":");
      var lnkObj = page.blocks[Number(partsTest[0])] && page.blocks[Number(partsTest[0])].links[Number(partsTest[1])];
      var href = lnkObj ? window.DossierViewer.normalizeUrl(lnkObj.url) : "";
      if (!href || href === "https://") {
        showToast("أدخل رابطاً صحيحاً أولاً للتجربة");
        return;
      }
      window.open(href, "_blank", "noopener,noreferrer");
    }
  });

  // Direct Screenshot Paste (Ctrl+V) into active page
  document.addEventListener("paste", function (e) {
    if (!state || getCaseAccess(currentUser, state) === "view" || getCaseAccess(currentUser, state) === "none") return;
    var items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    var imageItem = null;
    for (var i = 0; i < items.length; i++) {
      if (items[i].type && items[i].type.indexOf("image/") === 0) {
        imageItem = items[i];
        break;
      }
    }
    if (!imageItem) return;
    var page = getSelectedPage();
    if (!page) return;
    var file = imageItem.getAsFile();
    if (!file) return;
    e.preventDefault();
    compressImageFile(file, 1400, 0.82).then(function (dataUrl) {
      pushUndo();
      var blkId = uid("blk");
      page.blocks.push({
        id: blkId,
        type: "image",
        tag: "دليل مرئي",
        caption: "لقطة شاشة ملصوقة",
        src: dataUrl
      });
      lastAddedBlockId = blkId;
      renderSelectedPageEditor();
      refreshAll(true);
      viewer.jumpToPageId(page.id);
      showToast("تم لصق الصورة كدليل جديد في الصفحة ✅");
    });
  });

  // ==========================================================
  // ADMIN PANEL: Users, Passwords, Permissions, Departments, Audit
  // ==========================================================
  var adminUserFormWrap = document.getElementById("admin-user-form-wrap");
  var adminUsersListEl = document.getElementById("admin-users-list");
  var adminDeptsListEl = document.getElementById("admin-depts-list");
  var adminAuditEl = document.getElementById("admin-audit-log");
  var admDeptPermsList = document.getElementById("adm-dept-perms-list");
  var admCasePermsList = document.getElementById("adm-case-perms-list");

  function renderAdminAuditLog() {
    if (!adminAuditEl) return;
    var esc = window.DossierViewer.escapeHtml;
    var logs = store.auditLog || [];
    if (!logs.length) {
      adminAuditEl.innerHTML = '<div style="color:#767b87;">لا توجد عمليات مسجلة بعد.</div>';
      return;
    }
    adminAuditEl.innerHTML = logs
      .slice(0, 25)
      .map(function (l) {
        return (
          '<div class="audit-row"><strong>' +
          esc(l.user) +
          "</strong> — " +
          esc(l.action) +
          (l.caseNumber ? ' <span style="color:#e9c990;">[' + esc(l.caseNumber) + "]</span>" : "") +
          ' <span style="opacity:0.65;">(' +
          esc(l.time) +
          ")</span></div>"
        );
      })
      .join("");
  }

  var logsSearchEl = document.getElementById("logs-search-input");
  var logsCategoryEl = document.getElementById("logs-category-filter");
  var logsStatsEl = document.getElementById("logs-stats-strip");
  var logsTbodyEl = document.getElementById("logs-table-body");

  function renderLogsView() {
    if (!logsTbodyEl) return;
    var esc = window.DossierViewer.escapeHtml;
    var logs = store.auditLog || [];
    var catFilter = logsCategoryEl ? logsCategoryEl.value : "all";
    var query = (logsSearchEl ? logsSearchEl.value : "").trim().toLowerCase();

    var catMeta = {
      edits: { label: "✏️ تعديل", cls: "cat-edits" },
      cases: { label: "📁 قضايا", cls: "cat-cases" },
      auth: { label: "🔐 أمان ودخول", cls: "cat-auth" },
      admin: { label: "🛡️ إدارة", cls: "cat-admin" },
      export: { label: "📤 تصدير وتوقيع", cls: "cat-export" }
    };

    var counts = { total: logs.length, edits: 0, cases: 0, auth: 0, admin: 0, export: 0 };
    logs.forEach(function (l) {
      var c = l.category || inferAuditCategory(l.action);
      if (counts[c] !== undefined) counts[c] += 1;
    });

    if (logsStatsEl) {
      logsStatsEl.innerHTML =
        '<div class="logs-stat-chip">📊 الإجمالي: <strong>' + counts.total + "</strong></div>" +
        '<div class="logs-stat-chip">✏️ تعديلات: <strong>' + counts.edits + "</strong></div>" +
        '<div class="logs-stat-chip">📁 إدارة قضايا: <strong>' + counts.cases + "</strong></div>" +
        '<div class="logs-stat-chip">🔐 دخول وأمان: <strong>' + counts.auth + "</strong></div>" +
        '<div class="logs-stat-chip">🛡️ صلاحيات وأقسام: <strong>' + counts.admin + "</strong></div>" +
        '<div class="logs-stat-chip">📤 تصدير وتواقيع: <strong>' + counts.export + "</strong></div>";
    }

    var filtered = logs.filter(function (l) {
      var c = l.category || inferAuditCategory(l.action);
      if (catFilter !== "all" && c !== catFilter) return false;
      if (!query) return true;
      return (
        String(l.user || "").toLowerCase().indexOf(query) !== -1 ||
        String(l.action || "").toLowerCase().indexOf(query) !== -1 ||
        String(l.caseNumber || "").toLowerCase().indexOf(query) !== -1 ||
        String(l.time || "").toLowerCase().indexOf(query) !== -1
      );
    });

    if (!filtered.length) {
      logsTbodyEl.innerHTML =
        '<tr><td colspan="5" style="text-align:center;padding:24px;color:#8b95a6;">لا توجد سجلات مطابقة لعوامل التصفية.</td></tr>';
      return;
    }

    logsTbodyEl.innerHTML = filtered
      .map(function (l) {
        var c = l.category || inferAuditCategory(l.action);
        var info = catMeta[c] || { label: c, cls: "" };
        return (
          "<tr>" +
          '<td dir="ltr" style="white-space:nowrap;font-family:var(--font-mono);font-size:0.74rem;color:#9ba5b5;">' +
          esc(l.time || "—") +
          "</td>" +
          '<td style="font-weight:700;color:#f3f4f6;">' +
          esc(l.user || "النظام") +
          "</td>" +
          '<td><span class="log-cat-pill ' +
          info.cls +
          '">' +
          esc(info.label) +
          "</span></td>" +
          '<td style="font-family:var(--font-mono);font-size:0.75rem;color:#e9c990;">' +
          esc(l.caseNumber || "—") +
          "</td>" +
          "<td>" +
          esc(l.action || "") +
          "</td>" +
          "</tr>"
        );
      })
      .join("");
  }

  if (logsSearchEl) logsSearchEl.addEventListener("input", renderLogsView);
  if (logsCategoryEl) logsCategoryEl.addEventListener("change", renderLogsView);

  var btnLogsCsv = document.getElementById("btn-export-logs-csv");
  var btnLogsJson = document.getElementById("btn-export-logs-json");
  var btnLogsClear = document.getElementById("btn-clear-logs");
  var btnAdminCsv = document.getElementById("btn-admin-export-logs-csv");
  var btnAdminJson = document.getElementById("btn-admin-export-logs-json");
  var btnAdminOpenLogs = document.getElementById("btn-admin-open-logs");

  if (btnLogsCsv) btnLogsCsv.addEventListener("click", function () { exportAuditLogs("csv"); });
  if (btnAdminCsv) btnAdminCsv.addEventListener("click", function () { exportAuditLogs("csv"); });
  if (btnLogsJson) btnLogsJson.addEventListener("click", function () { exportAuditLogs("json"); });
  if (btnAdminJson) btnAdminJson.addEventListener("click", function () { exportAuditLogs("json"); });
  if (btnAdminOpenLogs) btnAdminOpenLogs.addEventListener("click", function () { showScreen("logs"); });
  if (btnLogsClear) {
    btnLogsClear.addEventListener("click", function () {
      if (!currentUser || currentUser.role !== "admin") {
        showToast("تفريغ السجل متاح لمدير النظام فقط 🚫");
        return;
      }
      if (!confirm("هل تريد مسح جميع اللوقات القديمة والاحتفاظ ببداية جديدة؟")) return;
      store.auditLog = [];
      addAudit("تفريغ سجل اللوقات من قبل مدير النظام", "admin");
      renderLogsView();
      showToast("تم تفريغ السجل ✅");
    });
  }

  function renderUserPermsEditorRows(userObj) {
    var esc = window.DossierViewer.escapeHtml;
    var isAdminRole = document.getElementById("adm-user-role").value === "admin";
    document.getElementById("adm-custom-perms-section").style.display = isAdminRole ? "none" : "block";

    if (admDeptPermsList) {
      admDeptPermsList.innerHTML = store.departments
        .map(function (d) {
          var cur = (userObj && userObj.deptPerms && userObj.deptPerms[d.id]) || "none";
          return (
            '<div class="adm-perm-row">' +
            "<span>" +
            esc(d.icon + " " + d.name) +
            "</span>" +
            '<select data-adm-dept-perm="' +
            esc(d.id) +
            '">' +
            '<option value="none"' + (cur === "none" ? " selected" : "") + ">🚫 مخفي</option>" +
            '<option value="view"' + (cur === "view" ? " selected" : "") + ">👁️ عرض فقط</option>" +
            '<option value="edit"' + (cur === "edit" ? " selected" : "") + ">✏️ عرض وتعديل</option>" +
            '<option value="manage"' + (cur === "manage" ? " selected" : "") + ">⚙️ إدارة كاملة</option>" +
            "</select></div>"
          );
        })
        .join("");
    }

    if (admCasePermsList) {
      admCasePermsList.innerHTML = store.cases
        .map(function (c) {
          var cur = (userObj && userObj.casePerms && userObj.casePerms[c.id]) || "";
          return (
            '<div class="adm-perm-row">' +
            '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:190px;">' +
            esc((c.meta.caseNumber || "CASE") + " — " + (c.meta.title || "")) +
            "</span>" +
            '<select data-adm-case-perm="' +
            esc(c.id) +
            '">' +
            '<option value=""' + (cur === "" ? " selected" : "") + ">حسب القسم</option>" +
            '<option value="none"' + (cur === "none" ? " selected" : "") + ">🚫 حجب هذه القضية</option>" +
            '<option value="view"' + (cur === "view" ? " selected" : "") + ">👁️ عرض فقط</option>" +
            '<option value="edit"' + (cur === "edit" ? " selected" : "") + ">✏️ عرض وتعديل</option>" +
            '<option value="manage"' + (cur === "manage" ? " selected" : "") + ">⚙️ إدارة كاملة</option>" +
            "</select></div>"
          );
        })
        .join("");
    }
  }

  function openUserForm(userObj) {
    adminUserFormWrap.style.display = "flex";
    document.getElementById("adm-user-id").value = userObj ? userObj.id : "";
    document.getElementById("adm-user-display").value = userObj ? userObj.displayName : "";
    document.getElementById("adm-user-badge").value = userObj ? userObj.badge : "AGENT";
    document.getElementById("adm-user-username").value = userObj ? userObj.username : "";
    document.getElementById("adm-user-password").value = "";
    document.getElementById("adm-user-role").value = userObj ? userObj.role : "member";
    document.getElementById("adm-user-active").value = userObj && userObj.active === false ? "false" : "true";
    document.getElementById("adm-perm-create").checked = userObj ? userObj.canCreateCases !== false : true;
    document.getElementById("adm-perm-move").checked = userObj ? Boolean(userObj.canMoveCases) : false;
    document.getElementById("adm-perm-delete").checked = userObj ? Boolean(userObj.canDeleteCases) : false;
    document.getElementById("adm-perm-export").checked = userObj ? userObj.canExport !== false : true;
    renderUserPermsEditorRows(userObj);
  }

  function renderAdminPanel() {
    var esc = window.DossierViewer.escapeHtml;
    if (adminUsersListEl) {
      adminUsersListEl.innerHTML = store.users
        .map(function (u) {
          var roleBadge = u.role === "admin" ? "👑 مسؤول" : "👤 عضو";
          var statusTxt = u.active === false ? " (موقوف)" : "";
          return (
            '<div class="admin-user-card">' +
            '<div style="min-width:0;">' +
            '<div style="font-size:0.8rem;font-weight:800;color:#f3f4f6;">' +
            esc(u.displayName) +
            ' <span style="font-size:0.68rem;color:#e9c990;">[' +
            esc(u.badge) +
            "]</span></div>" +
            '<div style="font-size:0.71rem;color:#9ba5b5;">@' +
            esc(u.username) +
            " • " +
            roleBadge +
            statusTxt +
            "</div></div>" +
            '<div class="inline-upload-row">' +
            '<button type="button" class="mini-btn" data-adm-edit-user="' + esc(u.id) + '">✏️ تعديل</button>' +
            (u.id !== "usr_admin"
              ? '<button type="button" class="row-del-btn" data-adm-del-user="' + esc(u.id) + '">حذف</button>'
              : "") +
            "</div></div>"
          );
        })
        .join("");
    }

    if (adminDeptsListEl) {
      adminDeptsListEl.innerHTML = store.departments
        .map(function (d) {
          var isSystemDept = d.id === "general" || d.id === "closed";
          return (
            '<div class="admin-dept-row">' +
            '<span style="font-size:0.79rem;font-weight:700;">' +
            esc(d.icon + " " + d.name) +
            "</span>" +
            (!isSystemDept
              ? '<button type="button" class="row-del-btn" data-adm-del-dept="' + esc(d.id) + '">حذف</button>'
              : '<span style="font-size:0.7rem;color:#8b95a6;">أساسي</span>') +
            "</div>"
          );
        })
        .join("");
    }

    var reqLoginChk = document.getElementById("adm-set-require-login");
    var pubCourtChk = document.getElementById("adm-set-public-court");
    var timeoutInp = document.getElementById("adm-set-timeout");
    var fbKeyInp = document.getElementById("adm-set-firebase-apikey");
    if (reqLoginChk) reqLoginChk.checked = store.settings.requireLogin !== false;
    if (pubCourtChk) pubCourtChk.checked = store.settings.allowPublicCourtLinks !== false;
    if (timeoutInp) timeoutInp.value = store.settings.sessionTimeoutMins != null ? store.settings.sessionTimeoutMins : 60;
    if (fbKeyInp) fbKeyInp.value = store.settings.firebaseApiKey || "";
    renderAdminAuditLog();
  }

  document.getElementById("adm-user-role").addEventListener("change", function () {
    var uidVal = document.getElementById("adm-user-id").value;
    var existing = store.users.find(function (u) {
      return u.id === uidVal;
    });
    renderUserPermsEditorRows(existing);
  });

  document.getElementById("btn-admin-new-user").addEventListener("click", function () {
    openUserForm(null);
  });
  document.getElementById("btn-admin-cancel-user").addEventListener("click", function () {
    adminUserFormWrap.style.display = "none";
  });

  document.getElementById("btn-admin-save-user").addEventListener("click", function () {
    var editId = document.getElementById("adm-user-id").value;
    var displayName = document.getElementById("adm-user-display").value.trim();
    var badge = document.getElementById("adm-user-badge").value.trim() || "AGENT";
    var username = document.getElementById("adm-user-username").value.trim();
    var password = document.getElementById("adm-user-password").value;
    var role = document.getElementById("adm-user-role").value;
    var active = document.getElementById("adm-user-active").value === "true";

    if (!username || !displayName) {
      alert("أدخل الاسم الظاهر واسم المستخدم.");
      return;
    }

    var existing = editId
      ? store.users.find(function (u) {
          return u.id === editId;
        })
      : null;

    if (!existing && !password) {
      alert("أدخل كلمة المرور للمستخدم الجديد.");
      return;
    }

    var dupName = store.users.some(function (u) {
      return u.username.toLowerCase() === username.toLowerCase() && u.id !== editId;
    });
    if (dupName) {
      alert("اسم المستخدم مستخدم مسبقاً.");
      return;
    }

    var deptPerms = {};
    admDeptPermsList.querySelectorAll("[data-adm-dept-perm]").forEach(function (sel) {
      deptPerms[sel.getAttribute("data-adm-dept-perm")] = sel.value;
    });

    var casePerms = {};
    admCasePermsList.querySelectorAll("[data-adm-case-perm]").forEach(function (sel) {
      if (sel.value) casePerms[sel.getAttribute("data-adm-case-perm")] = sel.value;
    });

    var userPayload = normalizeUser({
      id: existing ? existing.id : uid("usr"),
      username: username,
      passwordHash: password ? hashPassword(password) : existing.passwordHash,
      displayName: displayName,
      badge: badge,
      role: role,
      active: active,
      canCreateCases: document.getElementById("adm-perm-create").checked,
      canMoveCases: document.getElementById("adm-perm-move").checked,
      canDeleteCases: document.getElementById("adm-perm-delete").checked,
      canExport: document.getElementById("adm-perm-export").checked,
      deptPerms: deptPerms,
      casePerms: casePerms
    });

    if (existing) {
      var idx = store.users.findIndex(function (u) {
        return u.id === existing.id;
      });
      store.users[idx] = userPayload;
      if (currentUser && currentUser.id === userPayload.id) currentUser = userPayload;
      addAudit("تعديل بيانات وصلاحيات @" + userPayload.username);
    } else {
      store.users.push(userPayload);
      addAudit("إضافة مستخدم جديد @" + userPayload.username);
    }

    adminUserFormWrap.style.display = "none";
    renderAdminPanel();
    applySessionUI();
    scheduleMetaSync();
    showToast("تم حفظ المستخدم وصلاحياته ✅");
  });

  if (adminUsersListEl) {
    adminUsersListEl.addEventListener("click", function (e) {
      var editBtn = e.target.closest("[data-adm-edit-user]");
      if (editBtn) {
        var u = store.users.find(function (x) {
          return x.id === editBtn.getAttribute("data-adm-edit-user");
        });
        if (u) openUserForm(u);
        return;
      }
      var delBtn = e.target.closest("[data-adm-del-user]");
      if (delBtn) {
        var delId = delBtn.getAttribute("data-adm-del-user");
        if (currentUser && currentUser.id === delId) {
          alert("لا يمكنك حذف حسابك الحالي وأنت مسجل دخول.");
          return;
        }
        if (!confirm("هل تريد حذف هذا المستخدم؟")) return;
        store.users = store.users.filter(function (x) {
          return x.id !== delId;
        });
        addAudit("حذف مستخدم");
        renderAdminPanel();
        scheduleMetaSync();
        showToast("تم حذف المستخدم");
      }
    });
  }

  document.getElementById("btn-admin-add-dept").addEventListener("click", function () {
    var nameInp = document.getElementById("adm-new-dept-name");
    var iconInp = document.getElementById("adm-new-dept-icon");
    var name = (nameInp.value || "").trim();
    if (!name) return;
    var icon = (iconInp.value || "📂").trim();
    var newDept = { id: uid("dept"), name: name, icon: icon, color: "#c59d5f" };
    store.departments.push(newDept);
    nameInp.value = "";
    addAudit("إضافة قسم جديد: " + name);
    renderDepartmentSelectors();
    renderAdminPanel();
    scheduleMetaSync();
    showToast("تمت إضافة القسم ✅");
  });

  if (adminDeptsListEl) {
    adminDeptsListEl.addEventListener("click", function (e) {
      var delBtn = e.target.closest("[data-adm-del-dept]");
      if (!delBtn) return;
      var deptId = delBtn.getAttribute("data-adm-del-dept");
      if (deptId === "general" || deptId === "closed") return;
      if (!confirm("حذف القسم سينقل جميع قضاياه إلى (القضايا العامة). هل تريد المتابعة؟")) return;
      store.cases.forEach(function (c) {
        if (c.departmentId === deptId) c.departmentId = "general";
      });
      store.departments = store.departments.filter(function (d) {
        return d.id !== deptId;
      });
      if (activeDeptId === deptId) activeDeptId = "general";
      addAudit("حذف قسم");
      renderDepartmentSelectors();
      renderDepartmentsGrid();
      renderCaseManagers();
      renderAdminPanel();
      scheduleMetaSync();
      if (serverSyncAvailable) pushConfigToServer();
      if (store.firebaseUrl) pushAllCasesToFirebase();
      showToast("تم حذف القسم ونقل قضاياه");
    });
  }

  document.getElementById("adm-set-require-login").addEventListener("change", function (e) {
    store.settings.requireLogin = e.target.checked;
    applySessionUI();
    scheduleMetaSync();
    showToast("تم تحديث إعداد تسجيل الدخول");
  });

  document.getElementById("adm-set-public-court").addEventListener("change", function (e) {
    store.settings.allowPublicCourtLinks = e.target.checked;
    scheduleMetaSync();
    showToast("تم تحديث إعداد رابط المحكمة");
  });

  var admTimeoutInp = document.getElementById("adm-set-timeout");
  if (admTimeoutInp) {
    admTimeoutInp.addEventListener("change", function (e) {
      var val = Number(e.target.value);
      store.settings.sessionTimeoutMins = isNaN(val) || val < 0 ? 60 : Math.min(1440, Math.round(val));
      e.target.value = store.settings.sessionTimeoutMins;
      scheduleMetaSync();
      showToast("تم تحديث مهلة الخمول (" + store.settings.sessionTimeoutMins + " دقيقة)");
    });
  }

  var admFbKeyInp = document.getElementById("adm-set-firebase-apikey");
  if (admFbKeyInp) {
    admFbKeyInp.addEventListener("change", function (e) {
      store.settings.firebaseApiKey = String(e.target.value || "").trim();
      scheduleMetaSync();
      showToast(store.settings.firebaseApiKey ? "تم حفظ Firebase Web API Key 🔐" : "تم مسح مفتاح Firebase API");
    });
  }

  // Preview / Court Mode Toggle
  var appLayoutEl = document.getElementById("app-layout");
  document.getElementById("btn-toggle-mode").addEventListener("click", function () {
    appLayoutEl.classList.add("court-preview-mode");
  });
  document.getElementById("btn-back-to-edit").addEventListener("click", function () {
    appLayoutEl.classList.remove("court-preview-mode");
  });

  // PDF Export
  function triggerPdfPrint() {
    if (state) addAudit("تصدير / طباعة PDF للقضية: " + (state.meta.caseNumber || ""), "export", state);
    window.print();
  }
  document.getElementById("btn-export-pdf").addEventListener("click", triggerPdfPrint);
  document.getElementById("btn-banner-pdf").addEventListener("click", triggerPdfPrint);

  // Config.js Manual Actions
  document.getElementById("btn-download-config-js").addEventListener("click", function () {
    var blob = new Blob([buildConfigJsString(false)], { type: "application/javascript;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "config.js";
    a.click();
    URL.revokeObjectURL(a.href);
    showToast("تم تنزيل ملف config.js المحدّث ✅");
  });

  document.getElementById("btn-copy-config-js").addEventListener("click", function () {
    var text = buildConfigJsString(false);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        showToast("تم نسخ محتوى config.js بالكامل 📋");
      });
    } else {
      liveConfigPreviewEl.select();
      document.execCommand("copy");
      showToast("تم نسخ معاينة الكونفيق");
    }
  });

  document.getElementById("btn-reload-from-config").addEventListener("click", function () {
    if (!confirm("هل تريد استبدال القضايا الحالية بالبيانات الموجودة في ملف config.js؟")) return;
    store = getConfigFallback();
    switchToCase(store.activeCaseId, false);
    showToast("تمت القراءة من config.js ✅");
  });

  // JSON Backup Save / Load
  document.getElementById("btn-save-json").addEventListener("click", function () {
    var blob = new Blob([JSON.stringify(store, null, 2)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "all-cases-backup.json";
    a.click();
    URL.revokeObjectURL(a.href);
    showToast("تم حفظ نسخة احتياطية لجميع القضايا ✅");
  });

  document.getElementById("input-load-json").addEventListener("change", function (e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function (ev) {
      try {
        var loaded = JSON.parse(ev.target.result);
        if (loaded && Array.isArray(loaded.cases) && loaded.cases.length) {
          store = {
            isInitialTemplate: false,
            updatedAt: Date.now(),
            activeCaseId: loaded.activeCaseId || loaded.cases[0].id,
            firebaseUrl: store.firebaseUrl || normalizeFirebaseUrl(loaded.firebaseUrl || ""),
            settings: Object.assign(defaultSettings(), loaded.settings || store.settings),
            departments: loaded.departments || store.departments,
            users: (loaded.users || store.users).map(normalizeUser),
            auditLog: loaded.auditLog || store.auditLog,
            cases: loaded.cases.map(normalizeCase)
          };
          switchToCase(store.activeCaseId, false);
          pushConfigToServer();
          if (store.firebaseUrl) {
            pushMetaToFirebase();
            pushAllCasesToFirebase();
          }
          showToast("تم استيراد جميع القضايا بنجاح ✅");
        } else if (loaded && loaded.meta && Array.isArray(loaded.pages)) {
          var importedCase = normalizeCase({ id: uid("case"), departmentId: "general", meta: loaded.meta, pages: loaded.pages }, 0);
          store.cases.unshift(importedCase);
          switchToCase(importedCase.id, true);
          showToast("تمت إضافة القضية من المسودة إلى الأرشيف ✅");
        } else {
          throw new Error("Invalid file");
        }
      } catch (err) {
        alert("تعذر قراءة ملف المسودة. تأكد من اختيار ملف JSON صحيح.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  });

  // Reset to config.js template
  document.getElementById("btn-reset-sample").addEventListener("click", function () {
    if (!confirm("هل تريد استعادة القضايا الافتراضية؟ سيتم حذف التعديلات المحلية.")) return;
    localStorage.removeItem(STORE_KEY);
    store = getConfigFallback();
    switchToCase(store.activeCaseId, false);
    showToast("تمت استعادة القالب الافتراضي");
  });

  // Export Standalone Self-Contained Court HTML
  function downloadStandaloneHtml(customFileName) {
    if (!state) return;
    addAudit("تصدير ملف HTML تفاعلي للقضية: " + (state.meta.caseNumber || ""), "export", state);
    var esc = window.DossierViewer.escapeHtml;
    var courtCss = document.getElementById("court-styles").textContent;
    var viewerScript = document.getElementById("court-viewer-engine").textContent;
    var safeJson = JSON.stringify(prepareCaseForViewer(state)).replace(/<\/script/gi, "<\\/script");
    var docTitle = esc((state.meta.caseNumber || "CASE") + " — " + (state.meta.title || "ملف التحقيق"));

    var standaloneHtml =
      '<!DOCTYPE html>\n<html lang="ar" dir="rtl">\n<head>\n' +
      '  <meta charset="UTF-8" />\n' +
      '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n' +
      "  <title>" +
      docTitle +
      "</title>\n" +
      '  <link rel="preconnect" href="https://fonts.googleapis.com" />\n' +
      '  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />\n' +
      '  <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&family=IBM+Plex+Mono:wght@400;600&display=swap" rel="stylesheet" />\n' +
      "  <style>\n" +
      courtCss +
      "\n  </style>\n</head>\n<body>\n" +
      '  <div class="viewer-shell" id="viewer-shell">\n' +
      '    <header class="court-banner">\n' +
      '      <div class="court-banner-title">\n' +
      '        <span class="court-badge">' +
      esc(state.meta.caseNumber || "CASE") +
      "</span>\n" +
      "        <span>" +
      esc(state.meta.title || "ملف تحقيق قضائي") +
      "</span>\n" +
      "      </div>\n" +
      '      <div class="court-banner-actions">\n' +
      '        <button type="button" class="cv-btn cv-btn-gold" onclick="window.print()">🖨️ حفظ / طباعة PDF</button>\n' +
      "      </div>\n" +
      "    </header>\n" +
      '    <div class="book-stage">\n' +
      '      <div class="book-viewport"><div class="book state-closed-front" id="dossier-book"></div></div>\n' +
      '      <div class="book-controls">\n' +
      '        <button type="button" class="cv-btn" id="btn-prev-spread">→ الصفحة السابقة</button>\n' +
      '        <span class="spread-status" id="spread-status">الغلاف</span>\n' +
      '        <div class="page-dots" id="page-dots"></div>\n' +
      '        <select class="quick-jump-select" id="quick-jump-select" title="الانتقال السريع إلى صفحة"></select>\n' +
      '        <button type="button" class="cv-btn" id="btn-sound-toggle" title="صوت تقليب الورق">🔊 صوت</button>\n' +
      '        <button type="button" class="cv-btn cv-btn-gold" id="btn-next-spread">الصفحة التالية ←</button>\n' +
      "      </div>\n" +
      "    </div>\n" +
      "  </div>\n" +
      '  <div class="print-container" id="print-container"></div>\n' +
      '  <div class="lightbox-overlay" id="lightbox-overlay">\n' +
      '    <button type="button" class="lightbox-close" id="lightbox-close">✕ إغلاق</button>\n' +
      '    <img id="lightbox-img" src="" alt="دليل مرئي" />\n' +
      '    <div class="lightbox-media-slot" id="lightbox-media-slot" style="display: none;"></div>\n' +
      '    <div class="lightbox-caption" id="lightbox-caption"></div>\n' +
      "  </div>\n" +
      "  <script>\n" +
      viewerScript +
      "\n  <\/script>\n" +
      "  <script>\n" +
      "    (function () {\n" +
      "      var CASE_DATA = " +
      safeJson +
      ";\n" +
      "      var viewer = window.DossierViewer.createViewer({\n" +
      '        shellEl: document.getElementById("viewer-shell"),\n' +
      '        bookEl: document.getElementById("dossier-book"),\n' +
      '        dotsEl: document.getElementById("page-dots"),\n' +
      '        statusEl: document.getElementById("spread-status"),\n' +
      '        prevBtn: document.getElementById("btn-prev-spread"),\n' +
      '        nextBtn: document.getElementById("btn-next-spread"),\n' +
      '        quickJumpEl: document.getElementById("quick-jump-select"),\n' +
      '        soundBtn: document.getElementById("btn-sound-toggle"),\n' +
      '        printEl: document.getElementById("print-container"),\n' +
      '        lightboxOverlay: document.getElementById("lightbox-overlay"),\n' +
      '        lightboxImg: document.getElementById("lightbox-img"),\n' +
      '        lightboxCaption: document.getElementById("lightbox-caption"),\n' +
      '        lightboxClose: document.getElementById("lightbox-close")\n' +
      "      });\n" +
      "      viewer.render(CASE_DATA, false);\n" +
      "    })();\n" +
      "  <\/script>\n" +
      "</body>\n</html>";

    var blob = new Blob([standaloneHtml], { type: "text/html;charset=utf-8" });
    var a = document.createElement("a");
    var fileBase = (state.meta.caseNumber || "case-file").replace(/[^\w\-]+/g, "_");
    a.href = URL.createObjectURL(blob);
    a.download = customFileName || fileBase + "-Court-Dossier.html";
    a.click();
    URL.revokeObjectURL(a.href);
    showToast("تم تصدير ملف المحكمة بنجاح 📤");
  }

  document.getElementById("btn-export-court-html").addEventListener("click", function () {
    downloadStandaloneHtml();
  });

  document.getElementById("btn-export-netlify-index").addEventListener("click", function () {
    downloadStandaloneHtml("index.html");
  });

  var copyCourtLinkBtn = document.getElementById("btn-copy-court-link");
  if (copyCourtLinkBtn) {
    copyCourtLinkBtn.addEventListener("click", function () {
      if (!state) return;
      var base = window.location.origin !== "null" ? window.location.origin + window.location.pathname : window.location.href.split("?")[0];
      var courtUrl = base + "?mode=court&case=" + encodeURIComponent(state.id);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(courtUrl).then(function () {
          showToast("تم نسخ رابط العرض للمحكمة 🔗");
        });
      } else {
        prompt("انسخ رابط العرض للمحكمة:", courtUrl);
      }
    });
  }

  var saveFbBtn = document.getElementById("btn-save-firebase-url");
  var fbInputEl = document.getElementById("cfg-firebase-url");
  if (saveFbBtn && fbInputEl) {
    saveFbBtn.addEventListener("click", function () {
      var cleanUrl = normalizeFirebaseUrl(fbInputEl.value);
      store.firebaseUrl = cleanUrl;
      fbInputEl.value = cleanUrl;
      saveStore(true);
      if (serverSyncAvailable) pushConfigToServer();
      if (cleanUrl) {
        initFirebaseSync();
        showToast("تم ربط Firebase! ☁️");
      } else {
        clearInterval(firebasePollTimer);
        updateSyncIndicators("local", "تم فصل Firebase");
      }
    });
  }

  // URL Params handling
  if (requestedCaseId && store.cases.some(function (c) { return c.id === requestedCaseId; })) {
    store.activeCaseId = requestedCaseId;
    state = getActiveCase();
    selectedPageId = state && state.pages[0] ? state.pages[0].id : null;
  }
  if (requestedMode === "court") {
    showScreen("case-workspace");
    appLayoutEl.classList.add("court-preview-mode");
    var backBtn = document.getElementById("btn-back-to-edit");
    if (backBtn) backBtn.style.display = "none";
  } else {
    showScreen("departments");
  }

  // Initial Mount
  evaluateAuthGate();
  renderDepartmentSelectors();
  renderDepartmentsGrid();
  populateCoverInputs();
  renderPagesList();
  renderSelectedPageEditor();
  refreshAll(false, true);
  checkServerHealth();
})();
