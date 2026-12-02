(function () {
  "use strict";

  var STORE_KEY = "fivem_cases_store_v2";
  var LEGACY_KEY = "fivem_case_file_v1";
  var PIN_KEY = "fivem_dossier_edit_pin";
  var isHttpMode = window.location.protocol === "http:" || window.location.protocol === "https:";
  var serverSyncAvailable = false;
  var serverRequiresPin = false;
  var syncTimer = null;
  var clientId = "cl_" + Math.random().toString(36).slice(2, 10);
  var liveEventSource = null;

  function uid(prefix) {
    return (prefix || "id") + "_" + Math.random().toString(36).slice(2, 9);
  }

  function createBlankCase(indexNum) {
    var today = new Date().toISOString().slice(0, 10).replace(/-/g, "/");
    return {
      id: uid("case"),
      meta: {
        agency: "إدارة التحقيقات الجنائية — LSPD / DOJ",
        caseNumber: "CASE-2026-0" + String(420 + (indexNum || 1)),
        stamp: "قيد التحقيق",
        title: "ملف قضية جديدة #" + (indexNum || 1),
        subtitle: "ملف تحقيق رسمي مرفوع أمام المحكمة المختصة",
        suspect: "اسم المتهم",
        suspectId: "ID: —",
        officer: "اسم المحقق",
        date: today,
        court: "المحكمة الجنائية العليا — لوس سانتوس",
        logo: "",
        theme: "classic",
        watermark: "on"
      },
      pages: [
        {
          id: uid("pg"),
          title: "ملخص الواقعة وبيانات الضبط",
          category: "محضر أولي",
          stamp: "سري",
          stampColor: "red",
          blocks: [
            {
              id: uid("blk"),
              type: "kv",
              title: "البيانات الميدانية",
              items: [
                { label: "موقع الواقعة", value: "لوس سانتوس" },
                { label: "التوقيت", value: "—" }
              ]
            },
            {
              id: uid("blk"),
              type: "text",
              title: "تفاصيل التحقيق",
              content: "اكتب ملخص القضية وتفاصيل المحضر هنا..."
            }
          ]
        }
      ]
    };
  }

  function normalizeCase(c, idx) {
    var copy = JSON.parse(JSON.stringify(c || {}));
    if (!copy.id) copy.id = uid("case");
    copy.meta = copy.meta || {};
    if (!copy.meta.theme) copy.meta.theme = "classic";
    if (!copy.meta.watermark) copy.meta.watermark = "on";
    if (!Array.isArray(copy.pages) || !copy.pages.length) {
      copy.pages = createBlankCase(idx + 1).pages;
    }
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
        cases: cfg.cases.map(normalizeCase)
      };
    }
    var first = createBlankCase(1);
    return {
      isInitialTemplate: true,
      updatedAt: Date.now(),
      activeCaseId: first.id,
      firebaseUrl: "",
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
            cases: parsed.cases.map(normalizeCase)
          };
        }
      } else {
        // Migrate legacy v1 single-case data if present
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
              cases: [migrated].concat(cfgStore.cases)
            };
          }
        }
      }
    } catch (e) {
      // ignore storage errors
    }

    // When served via server.js (HTTP) or Firebase is configured in config.js
    if (isHttpMode) {
      if (cfgStore.isInitialTemplate && localStore) {
        return localStore;
      }
      return cfgStore;
    }

    return localStore || cfgStore;
  }

  var store = loadInitialStore();

  function getActiveCase() {
    var found = store.cases.find(function (c) {
      return c.id === store.activeCaseId;
    });
    if (!found) {
      found = store.cases[0];
      store.activeCaseId = found.id;
    }
    return found;
  }

  // `state` always points to the currently open case object `{ id, meta, pages }`
  var state = getActiveCase();
  var selectedPageId = state.pages[0] ? state.pages[0].id : null;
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
    state = getActiveCase();
    selectedPageId = snap.selectedPageId;
    if (!getSelectedPage()) {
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
    }, 2600);
  }

  function buildConfigJsString(forPreview) {
    var payload = {
      isInitialTemplate: false,
      updatedAt: store.updatedAt,
      activeCaseId: store.activeCaseId,
      firebaseUrl: store.firebaseUrl || "",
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
      if (statusKind === "synced") {
        syncStatusBoxEl.innerHTML =
          '<strong style="color:#86efac;">🟢 متصل بسيرفر المزامنة المباشرة:</strong> أي تعديل تسويه على أي قضية ينحفظ فوراً داخل ملف <code>config.js</code> على جهازك.';
      } else {
        syncStatusBoxEl.innerHTML =
          '<strong style="color:#fde047;">🟡 وضع المتصفح المحلي:</strong> كل القضايا محفوظة في المتصفح. لتعديل ملف <code>config.js</code> تلقائياً على القرص مع كل تغيير، شغّل ملف <code>start.bat</code>.';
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
    var entered = prompt("هذا الموقع محمي برمز تعديل (EDIT_PIN). أدخل الرمز للمتابعة:");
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
        if (!res) return;
        if (res.ok) {
          updateSyncIndicators("synced", "✅ متزامن مع config.js");
        } else {
          updateSyncIndicators("local", "⚠️ تعذر حفظ config.js");
        }
      })
      .catch(function () {
        updateSyncIndicators("local", "⚠️ انقطع الاتصال بالسيرفر");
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
        if (!res) return;
        if (res.ok) {
          updateSyncIndicators("synced", "✅ متزامن مباشرة (مشاركة حية)");
        } else {
          updateSyncIndicators("local", "⚠️ تعذر الحفظ على السيرفر");
        }
      })
      .catch(function () {
        updateSyncIndicators("local", "⚠️ انقطع الاتصال بالسيرفر");
      });
  }

  function deleteCaseOnServer(caseId) {
    if (store.firebaseUrl && caseId) {
      fetch(store.firebaseUrl + "/cases/" + encodeURIComponent(caseId) + ".json", {
        method: "DELETE"
      }).catch(function () {
        // ignore
      });
    }
    if (!serverSyncAvailable || !caseId) return;
    fetch("/api/delete-case", {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify({
        clientId: clientId,
        caseId: caseId
      })
    }).catch(function () {
      // ignore
    });
  }

  var lastFirebaseSnapshot = "";
  var firebasePollTimer = null;

  function pushCaseToFirebase(caseObj) {
    if (!store.firebaseUrl || !caseObj) return;
    var payload = JSON.parse(JSON.stringify(caseObj));
    payload._updatedBy = clientId;
    payload._updatedAt = Date.now();
    fetch(store.firebaseUrl + "/cases/" + encodeURIComponent(caseObj.id) + ".json", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    })
      .then(function (r) {
        if (!r.ok) throw new Error("Firebase error");
        return r.json();
      })
      .then(function () {
        updateSyncIndicators("synced", "☁️ متزامن سحابياً (Firebase)");
      })
      .catch(function () {
        updateSyncIndicators("local", "⚠️ تعذر الحفظ في Firebase (تأكد من القواعد)");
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
    fetch(store.firebaseUrl + "/cases.json", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(map)
    })
      .then(function (r) {
        if (!r.ok) throw new Error("Firebase error");
        updateSyncIndicators("synced", "☁️ متزامن سحابياً (Firebase)");
      })
      .catch(function () {
        updateSyncIndicators("local", "⚠️ تعذر الحفظ في Firebase");
      });
  }

  function pullCasesFromFirebase(isInitial) {
    if (!store.firebaseUrl) return;
    fetch(store.firebaseUrl + "/cases.json", { cache: "no-store" })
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
        if (rawJson === lastFirebaseSnapshot) return;
        lastFirebaseSnapshot = rawJson;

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

        var prevActiveId = store.activeCaseId;
        store.cases = incomingCases;
        store.activeCaseId = incomingCases.some(function (c) {
          return c.id === prevActiveId;
        })
          ? prevActiveId
          : incomingCases[0].id;
        state = getActiveCase();
        if (!getSelectedPage()) selectedPageId = state.pages[0] ? state.pages[0].id : null;

        populateCoverInputs();
        renderPagesList();
        renderSelectedPageEditor();
        renderCaseManagers();
        viewer.render(state, !isInitial);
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
    pullCasesFromFirebase(true);
    firebasePollTimer = setInterval(function () {
      if (!document.hidden) pullCasesFromFirebase(false);
    }, 8000);
  }

  function applyRemoteStoreFromServer() {
    fetch("/api/config", { cache: "no-store" })
      .then(function (r) {
        return r.json();
      })
      .then(function (remote) {
        if (!remote || !Array.isArray(remote.cases) || !remote.cases.length) return;
        var prevActiveId = store.activeCaseId;
        store = {
          isInitialTemplate: Boolean(remote.isInitialTemplate),
          updatedAt: Number(remote.updatedAt) || Date.now(),
          activeCaseId: remote.cases.some(function (c) {
            return c.id === prevActiveId;
          })
            ? prevActiveId
            : remote.activeCaseId || remote.cases[0].id,
          cases: remote.cases.map(normalizeCase)
        };
        state = getActiveCase();
        if (!getSelectedPage()) {
          selectedPageId = state.pages[0] ? state.pages[0].id : null;
        }
        populateCoverInputs();
        renderPagesList();
        renderSelectedPageEditor();
        renderCaseManagers();
        viewer.render(state, true);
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
            if (idx !== -1) {
              store.cases[idx] = incoming;
            } else {
              store.cases.unshift(incoming);
            }
            if (incoming.id === state.id) {
              var activeEl = document.activeElement;
              var isTyping = activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA");
              if (!isTyping) {
                state = incoming;
                if (!getSelectedPage()) selectedPageId = state.pages[0] ? state.pages[0].id : null;
                populateCoverInputs();
                renderPagesList();
                renderSelectedPageEditor();
                viewer.render(state, true);
                showToast("تم تحديث هذه القضية من مستخدم آخر 🔄");
              }
            } else {
              renderCaseManagers();
              showToast("تم تحديث قضية (" + (incoming.meta.caseNumber || "") + ") 🔄");
            }
          } else if (msg.type === "case-deleted" && msg.caseId) {
            store.cases = store.cases.filter(function (c) {
              return c.id !== msg.caseId;
            });
            if (!store.cases.length) return;
            if (store.activeCaseId === msg.caseId) {
              store.activeCaseId = store.cases[0].id;
              state = getActiveCase();
              selectedPageId = state.pages[0] ? state.pages[0].id : null;
              populateCoverInputs();
              renderPagesList();
              renderSelectedPageEditor();
              viewer.render(state, false);
            } else {
              renderCaseManagers();
            }
            showToast("تم حذف قضية من مستخدم آخر");
          } else if (msg.type === "store-replaced") {
            applyRemoteStoreFromServer();
            showToast("تم تحديث الأرشيف من مستخدم آخر 🔄");
          }
        } catch (err) {
          // ignore event parse error
        }
      };
    } catch (e) {
      // ignore SSE error
    }
  }

  function scheduleServerSync() {
    if (!serverSyncAvailable && !store.firebaseUrl) return;
    updateSyncIndicators("synced", "⏳ جاري حفظ التعديل للجميع...");
    clearTimeout(syncTimer);
    var activeCopy = JSON.parse(JSON.stringify(state));
    syncTimer = setTimeout(function () {
      if (serverSyncAvailable) pushCaseToServer(activeCopy);
      if (store.firebaseUrl) pushCaseToFirebase(activeCopy);
    }, 350);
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
          updateSyncIndicators("local", "💾 حفظ بالمتصفح فقط (اربط Firebase لـ GitHub)");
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
      selectedPageId = pageId;
      document.querySelectorAll(".editor-tab").forEach(function (t) {
        t.classList.toggle("active", t.getAttribute("data-tab") === "pages");
      });
      document.querySelectorAll(".editor-panel").forEach(function (p) {
        p.classList.toggle("active", p.id === "panel-pages");
      });
      renderPagesList();
      renderSelectedPageEditor();
      viewer.jumpToPageId(pageId);
    }
  });

  // Case Switcher & Archive Rendering
  var caseSwitcherEl = document.getElementById("case-switcher-select");
  var casesArchiveEl = document.getElementById("cases-archive-list");
  var casesSearchEl = document.getElementById("cases-search-input");
  var casesTotalCountEl = document.getElementById("cases-total-count");

  function renderCaseManagers() {
    var esc = window.DossierViewer.escapeHtml;
    if (casesTotalCountEl) casesTotalCountEl.textContent = String(store.cases.length);

    if (caseSwitcherEl) {
      caseSwitcherEl.innerHTML = store.cases
        .map(function (c) {
          var label = (c.meta.caseNumber || "CASE") + " — " + (c.meta.title || "بدون عنوان");
          return (
            '<option value="' +
            esc(c.id) +
            '"' +
            (c.id === store.activeCaseId ? " selected" : "") +
            ">" +
            esc(label) +
            "</option>"
          );
        })
        .join("");
    }

    if (casesArchiveEl) {
      var q = (casesSearchEl ? casesSearchEl.value : "").trim().toLowerCase();
      var filtered = store.cases.filter(function (c) {
        if (!q) return true;
        var m = c.meta || {};
        return (
          (m.caseNumber || "").toLowerCase().indexOf(q) !== -1 ||
          (m.title || "").toLowerCase().indexOf(q) !== -1 ||
          (m.suspect || "").toLowerCase().indexOf(q) !== -1 ||
          (m.officer || "").toLowerCase().indexOf(q) !== -1
        );
      });

      if (!filtered.length) {
        casesArchiveEl.innerHTML =
          '<div style="color:#9ba5b5;font-size:0.8rem;padding:12px;text-align:center;">لا توجد قضايا مطابقة للبحث.</div>';
        return;
      }

      casesArchiveEl.innerHTML = filtered
        .map(function (c) {
          var m = c.meta || {};
          var activeCls = c.id === store.activeCaseId ? " active" : "";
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
            (c.pages ? c.pages.length : 0) +
            " صفحات</span>" +
            "</div>" +
            '<div class="case-card-actions">' +
            '<button type="button" class="mini-btn" data-dup-case="' +
            esc(c.id) +
            '" title="تكرار القضية">📄 تكرار</button>' +
            '<button type="button" class="mini-btn mini-btn-danger" data-del-case="' +
            esc(c.id) +
            '" title="حذف القضية">🗑️ حذف</button>' +
            "</div>" +
            "</div>"
          );
        })
        .join("");
    }
  }

  function refreshAll(preserveBookPosition, skipServerSync) {
    saveStore(skipServerSync);
    renderCaseManagers();
    viewer.render(state, preserveBookPosition);
    document.getElementById("banner-case-num").textContent = state.meta.caseNumber || "CASE";
    document.getElementById("banner-case-title").textContent = state.meta.title || "ملف تحقيق قضائي";
  }

  function switchToCase(caseId, shouldSyncServer) {
    var target = store.cases.find(function (c) {
      return c.id === caseId;
    });
    if (!target) return;
    store.activeCaseId = target.id;
    state = target;
    selectedPageId = state.pages[0] ? state.pages[0].id : null;
    populateCoverInputs();
    renderPagesList();
    renderSelectedPageEditor();
    refreshAll(false, !shouldSyncServer);
  }

  function createNewCase() {
    var newCase = createBlankCase(store.cases.length + 1);
    store.cases.unshift(newCase);
    switchToCase(newCase.id, true);
    showToast("تم إنشاء ملف قضية جديد ✅");
  }

  function duplicateCaseById(caseId) {
    var src = store.cases.find(function (c) {
      return c.id === caseId;
    });
    if (!src) return;
    var copy = JSON.parse(JSON.stringify(src));
    copy.id = uid("case");
    copy.meta.caseNumber = (copy.meta.caseNumber || "CASE") + "-COPY";
    copy.meta.title = (copy.meta.title || "قضية") + " (نسخة)";
    (copy.pages || []).forEach(function (p) {
      p.id = uid("pg");
      (p.blocks || []).forEach(function (b) {
        b.id = uid("blk");
      });
    });
    store.cases.unshift(copy);
    switchToCase(copy.id, true);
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
    if (!confirm("هل تريد حذف ملف القضية (" + ((target && target.meta.caseNumber) || "") + ") نهائياً؟")) return;
    store.cases = store.cases.filter(function (c) {
      return c.id !== caseId;
    });
    if (store.activeCaseId === caseId) {
      store.activeCaseId = store.cases[0].id;
    }
    deleteCaseOnServer(caseId);
    switchToCase(store.activeCaseId, false);
    showToast("تم حذف ملف القضية");
  }

  if (caseSwitcherEl) {
    caseSwitcherEl.addEventListener("change", function () {
      switchToCase(caseSwitcherEl.value);
    });
  }
  if (casesSearchEl) {
    casesSearchEl.addEventListener("input", renderCaseManagers);
  }
  document.getElementById("btn-toolbar-new-case").addEventListener("click", createNewCase);
  document.getElementById("btn-create-case").addEventListener("click", createNewCase);
  document.getElementById("btn-dup-current-case").addEventListener("click", function () {
    duplicateCaseById(state.id);
  });

  if (casesArchiveEl) {
    casesArchiveEl.addEventListener("click", function (e) {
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
        switchToCase(card.getAttribute("data-open-case"));
        showToast("تم فتح القضية: " + (state.meta.caseNumber || ""));
      }
    });
  }

  // Compress uploaded images via Canvas so Discord HTML & config.js stay lightweight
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

  // Cover Fields Binding
  var metaBindings = [
    ["meta-agency", "agency"],
    ["meta-case-number", "caseNumber"],
    ["meta-stamp", "stamp"],
    ["meta-title", "title"],
    ["meta-subtitle", "subtitle"],
    ["meta-suspect", "suspect"],
    ["meta-suspect-id", "suspectId"],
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

  function populateCoverInputs() {
    if (!state.meta.labels) {
      state.meta.labels = Object.assign({}, initialDomLabels);
    }
    metaBindings.forEach(function (pair) {
      var el = document.getElementById(pair[0]);
      if (el) el.value = state.meta[pair[1]] || "";
    });
    syncLabelsToDom(state.meta.labels);
  }

  metaBindings.forEach(function (pair) {
    var el = document.getElementById(pair[0]);
    if (!el) return;
    var evt = el.tagName === "SELECT" ? "change" : "input";
    el.addEventListener(evt, function () {
      state.meta[pair[1]] = el.value;
      refreshAll(true);
    });
  });

  labelKeys.forEach(function (k) {
    var inp = document.getElementById("lbl-" + k);
    if (!inp) return;
    inp.addEventListener("input", function () {
      if (!state.meta.labels) state.meta.labels = Object.assign({}, initialDomLabels);
      state.meta.labels[k] = inp.value;
      var domLbl = document.querySelector('[data-label-for="' + k + '"]');
      if (domLbl) domLbl.textContent = inp.value || initialDomLabels[k] || "";
      refreshAll(true);
    });
  });

  document.getElementById("input-logo-upload").addEventListener("change", function (e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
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
      document.querySelectorAll(".editor-tab").forEach(function (t) {
        t.classList.toggle("active", t === tabBtn);
      });
      document.querySelectorAll(".editor-panel").forEach(function (p) {
        p.classList.toggle("active", p.id === "panel-" + target);
      });
      if (target === "cover") {
        viewer.goToSheet(0);
      } else if (target === "pages" && selectedPageId) {
        viewer.jumpToPageId(selectedPageId);
      }
    });
  });

  // Pages List & Block Editor
  var pagesListEl = document.getElementById("editor-pages-list");
  var pageEditorEl = document.getElementById("selected-page-editor");

  function getSelectedPage() {
    return state.pages.find(function (p) {
      return p.id === selectedPageId;
    });
  }

  function renderPagesList() {
    var esc = window.DossierViewer.escapeHtml;
    if (!state.pages.length) {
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
          quote: "💬 شهادة / اقتباس"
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
      "</div>" +
      blocksHtml;

    if (lastAddedBlockId) {
      var newCard = pageEditorEl.querySelector('[data-block-card-id="' + lastAddedBlockId + '"]');
      if (newCard && newCard.scrollIntoView) {
        newCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      lastAddedBlockId = null;
    }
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
              { label: "الموقع", value: "لوس سانتوس" },
              { label: "التوقيت", value: "00:00" },
              { label: "المركبة / اللوحة", value: "—" },
              { label: "المضبوطات", value: "—" }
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
        stamp: "دليل مقبول",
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
    if (dIdx < 0 || dIdx >= state.pages.length) return;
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

  // Selected Page Editor Events (Delegated)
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
      }
      page.blocks.push(newBlock);
      lastAddedBlockId = newBlock.id;
      renderSelectedPageEditor();
      refreshAll(true);
      showToast("تمت إضافة القسم (اضغط ↩️ تراجع لإلغائه)");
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
    switchToCase(store.activeCaseId);
    showToast("تمت القراءة من config.js ✅");
  });

  // JSON Backup Save / Load (supports full multi-case store OR single-case draft)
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
            cases: loaded.cases.map(normalizeCase)
          };
          switchToCase(store.activeCaseId, false);
          pushConfigToServer();
          showToast("تم استيراد جميع القضايا بنجاح ✅");
        } else if (loaded && loaded.meta && Array.isArray(loaded.pages)) {
          var importedCase = normalizeCase({ id: uid("case"), meta: loaded.meta, pages: loaded.pages }, 0);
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

  // Reset to config.js initial template
  document.getElementById("btn-reset-sample").addEventListener("click", function () {
    if (!confirm("هل تريد استعادة القضايا الافتراضية؟ سيتم حذف التعديلات الحالية.")) return;
    localStorage.removeItem(STORE_KEY);
    store = getConfigFallback();
    switchToCase(store.activeCaseId);
    showToast("تمت استعادة القالب الافتراضي");
  });

  // Export Standalone Self-Contained Court HTML (for current active case)
  function downloadStandaloneHtml(customFileName) {
    var esc = window.DossierViewer.escapeHtml;
    var courtCss = document.getElementById("court-styles").textContent;
    var viewerScript = document.getElementById("court-viewer-engine").textContent;
    var safeJson = JSON.stringify(state).replace(/<\/script/gi, "<\\/script");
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
        showToast("تم ربط Firebase! نزّل config.js وارفعه لـ GitHub ☁️");
      } else {
        clearInterval(firebasePollTimer);
        updateSyncIndicators("local", "تم فصل Firebase");
      }
    });
  }

  // URL Params (?case=...&mode=court&fb=...)
  var urlParams = new URLSearchParams(window.location.search);
  var requestedFb = urlParams.get("fb");
  if (requestedFb) {
    store.firebaseUrl = normalizeFirebaseUrl(requestedFb);
  }
  var requestedCaseId = urlParams.get("case");
  var requestedMode = urlParams.get("mode");
  if (requestedCaseId && store.cases.some(function (c) { return c.id === requestedCaseId; })) {
    store.activeCaseId = requestedCaseId;
    state = getActiveCase();
    selectedPageId = state.pages[0] ? state.pages[0].id : null;
  }
  if (requestedMode === "court") {
    appLayoutEl.classList.add("court-preview-mode");
    var backBtn = document.getElementById("btn-back-to-edit");
    if (backBtn) backBtn.style.display = "none";
  }

  // Initial Mount
  populateCoverInputs();
  renderPagesList();
  renderSelectedPageEditor();
  refreshAll(false, true);
  checkServerHealth();
})();
