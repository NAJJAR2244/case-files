window.CASE_DOSSIER_CONFIG = {
  "isInitialTemplate": false,
  "updatedAt": 1796250230981,
  "activeCaseId": "case_demo_1",
  "firebaseUrl": "https://fivem-cases-default-rtdb.firebaseio.com",
  "settings": {
    "requireLogin": true,
    "allowPublicCourtLinks": true,
    "sessionTimeoutMins": 60,
    "firebaseApiKey": ""
  },
  "departments": [
    {
      "color": "#c59d5f",
      "icon": "📁",
      "id": "general",
      "name": "القضايا العامة"
    },
    {
      "color": "#ef4444",
      "icon": "🛡️",
      "id": "swat",
      "name": "القوات الخاصة (SWAT)"
    },
    {
      "color": "#3b82f6",
      "icon": "🔍",
      "id": "cid",
      "name": "المباحث والتحريات"
    },
    {
      "color": "#a855f7",
      "icon": "🔒",
      "id": "classified",
      "name": "الملفات السرية"
    },
    {
      "color": "#c59d5f",
      "icon": "📂",
      "id": "dept_19t1f1p",
      "name": "وزارة العدل"
    },
    {
      "color": "#64748b",
      "icon": "🔒",
      "id": "closed",
      "name": "القضايا المغلقة"
    }
  ],
  "users": [
    {
      "active": true,
      "badge": "S-46",
      "canCreateCases": true,
      "canDeleteCases": true,
      "canExport": true,
      "canMoveCases": true,
      "deptPerms": {
        "cid": "none",
        "classified": "none",
        "dept_19t1f1p": "none",
        "general": "none",
        "swat": "none"
      },
      "displayName": "بلاك ريفن",
      "id": "usr_admin",
      "passwordHash": "0g298u3tpb$c7d2110280513ce1189e63a288191d3d4496fa20c6efe6625a55a8d98f84b8a7",
      "role": "admin",
      "username": "Black Raven",
      "casePerms": {}
    },
    {
      "active": true,
      "badge": "S-10",
      "canCreateCases": true,
      "canDeleteCases": false,
      "canExport": true,
      "canMoveCases": true,
      "deptPerms": {
        "cid": "view",
        "classified": "none",
        "closed": "none",
        "dept_19t1f1p": "view",
        "general": "view",
        "swat": "edit"
      },
      "displayName": "فهد مساعد",
      "id": "usr_b7nbeh7",
      "passwordHash": "qdpvydmodn$82388b0fcdd09bae64c35c03d303396da5d16952fe7789584dabc830bea7f223",
      "role": "member",
      "username": "Fahad Mosad",
      "casePerms": {}
    },
    {
      "active": true,
      "badge": "وزارة العدل",
      "canCreateCases": false,
      "canDeleteCases": false,
      "canExport": false,
      "canMoveCases": false,
      "deptPerms": {
        "cid": "none",
        "classified": "none",
        "dept_19t1f1p": "view",
        "general": "none",
        "swat": "none"
      },
      "displayName": "وزارة العدل",
      "id": "usr_n4uj2bt",
      "passwordHash": "pq6rkf59ne$46ee56dd017d9df68b2e6290851c992be731363db102a3767049ef313418b890",
      "role": "member",
      "username": "وزارة العدل",
      "casePerms": {}
    }
  ],
  "auditLog": [
    {
      "id": "log_lf233oj",
      "time": "2026-12-02 01:23:16",
      "user": "بلاك ريفن (@Black Raven)",
      "category": "edits",
      "caseNumber": "CASE-2026-0422",
      "action": "تعديل بيانات أو محتوى القضية: ملف قضية جنائية متكاملة #2"
    },
    {
      "id": "log_7rfw0br",
      "time": "2026-12-02 01:23:16",
      "user": "بلاك ريفن (@Black Raven)",
      "category": "cases",
      "caseNumber": "القوات الخاصة",
      "action": "إنشاء قضية جديدة (CASE-2026-0422)"
    },
    {
      "action": "تسجيل دخول ناجح",
      "caseNumber": "القوات الخاصة",
      "category": "auth",
      "id": "log_9rlghmv",
      "time": "2026-12-02 01:21:45",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "تسجيل خروج",
      "caseNumber": "القوات الخاصة",
      "category": "auth",
      "id": "log_8rj514d",
      "time": "2026-12-02 01:21:20",
      "user": "فهد مساعد (@Fahad Mosad)"
    },
    {
      "action": "تسجيل دخول ناجح",
      "caseNumber": "القوات الخاصة",
      "category": "auth",
      "id": "log_td26y1y",
      "time": "2026-12-02 01:13:32",
      "user": "فهد مساعد (@Fahad Mosad)"
    },
    {
      "action": "تسجيل خروج",
      "caseNumber": "القوات الخاصة",
      "category": "auth",
      "id": "log_97wqevz",
      "time": "2026-12-02 01:13:20",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "تعديل بيانات وصلاحيات @Fahad Mosad",
      "caseNumber": "القوات الخاصة",
      "category": "admin",
      "id": "log_cu46i1h",
      "time": "2026-12-02 01:13:13",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "نقل قضية (القوات الخاصة) من القضايا العامة إلى وزارة العدل",
      "caseNumber": "القوات الخاصة",
      "category": "cases",
      "id": "log_wlyx4af",
      "time": "2026-12-02 01:12:23",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "فك قفل القضية (القوات الخاصة) وإعادتها إلى قسم [القضايا العامة]",
      "caseNumber": "القوات الخاصة",
      "category": "cases",
      "id": "log_s2bj54u",
      "time": "2026-12-02 01:12:14",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "اعتماد وقفل القضية (القوات الخاصة) ونقلها من قسم [القضايا العامة] إلى القضايا المغلقة",
      "caseNumber": "القوات الخاصة",
      "category": "cases",
      "id": "log_sxohkfs",
      "time": "2026-12-02 01:12:01",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "تعديل بيانات أو محتوى القضية: المشاركة في اعدام عسكري",
      "caseNumber": "القوات الخاصة",
      "category": "edits",
      "id": "log_fcvmdh9",
      "time": "2026-12-02 01:11:58",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "فك قفل القضية (القوات الخاصة) وإعادتها إلى قسم [القضايا العامة]",
      "caseNumber": "القوات الخاصة",
      "category": "cases",
      "id": "log_sm96zhw",
      "time": "2026-12-02 01:11:58",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "حذف قضية (CASE-2026-0422)",
      "caseNumber": "CASE-2026-0422",
      "category": "cases",
      "id": "log_0b6stoz",
      "time": "2026-12-02 01:06:23",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "تعديل بيانات أو محتوى القضية: ملف قضية جنائية متكاملة #2",
      "caseNumber": "CASE-2026-0422",
      "category": "edits",
      "id": "log_omf1p40",
      "time": "2026-12-02 01:06:10",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "إنشاء قضية جديدة (CASE-2026-0422)",
      "caseNumber": "القوات الخاصة",
      "category": "cases",
      "id": "log_yo0aw40",
      "time": "2026-12-02 01:06:10",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "تعديل بيانات أو محتوى القضية: المشاركة في اعدام عسكري",
      "caseNumber": "القوات الخاصة",
      "category": "edits",
      "id": "log_nyyy13t",
      "time": "2026-12-02 01:03:05",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "اعتماد وقفل القضية نهائياً (القوات الخاصة)",
      "caseNumber": "القوات الخاصة",
      "category": "cases",
      "id": "log_2snq72m",
      "time": "2026-12-02 01:03:05",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "تصدير ملف HTML تفاعلي للقضية: القوات الخاصة",
      "caseNumber": "القوات الخاصة",
      "category": "export",
      "id": "log_8kd4cjs",
      "time": "2026-12-02 01:02:00",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "تعديل بيانات أو محتوى القضية: المشاركة في اعدام عسكري",
      "caseNumber": "القوات الخاصة",
      "category": "edits",
      "id": "log_kk658lq",
      "time": "2026-12-02 01:00:33",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "تحديث المحققين المشاركين (القوات الخاصة): بلاك ريفن، فهد مساعد",
      "caseNumber": "القوات الخاصة",
      "category": "cases",
      "id": "log_se67it6",
      "time": "2026-12-02 01:00:33",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "إضافة مستخدم جديد @وزارة العدل",
      "caseNumber": "القوات الخاصة",
      "category": "admin",
      "id": "log_r14zmy7",
      "time": "2026-12-02 00:59:40",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "تسجيل دخول ناجح",
      "caseNumber": "القوات الخاصة",
      "category": "auth",
      "id": "log_i8vgsbw",
      "time": "2026-12-02 00:58:33",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "تسجيل خروج",
      "caseNumber": "القوات الخاصة",
      "category": "auth",
      "id": "log_q351iuk",
      "time": "2026-12-02 00:57:30",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "إسناد القضية (القوات الخاصة) إلى: فهد مساعد",
      "time": "2026-12-02 00:49",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "إسناد القضية (القوات الخاصة) إلى: بلاك ريفن",
      "time": "2026-12-02 00:49",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "نقل قضية (القوات الخاصة) من القضايا العامة إلى وزارة العدل",
      "time": "2026-12-02 00:49",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "تعديل بيانات وصلاحيات @Black Raven",
      "time": "2026-12-02 00:37",
      "user": "بلاك ريفن (@Black Raven)"
    },
    {
      "action": "إضافة مستخدم جديد @Fahad Mosad",
      "time": "2026-12-02 00:36",
      "user": "مدير النظام (@admin)"
    },
    {
      "action": "حذف قسم",
      "time": "2026-12-02 00:24",
      "user": "مدير النظام (@admin)"
    },
    {
      "action": "إضافة قسم جديد: وزارة العدل",
      "time": "2026-12-02 00:24",
      "user": "مدير النظام (@admin)"
    },
    {
      "action": "تسجيل دخول ناجح",
      "time": "2026-12-02 00:21",
      "user": "مدير النظام (@admin)"
    }
  ],
  "cases": [
    {
      "_updatedAt": 1796250211924,
      "_updatedBy": "cl_jzpki15i",
      "assignedUserId": "",
      "departmentId": "dept_19t1f1p",
      "id": "case_6ybi8re",
      "isLocked": false,
      "lockedAt": "",
      "lockedBy": "",
      "lockedFromDeptId": "",
      "lockedFromDeptName": "",
      "meta": {
        "agency": "إدارة التحقيقات الجنائية — LSPD / DOJ",
        "caseNumber": "CASE-2026-0422",
        "court": "المحكمة الجنائية العليا — لوس سانتوس",
        "date": "2026/12/02",
        "labels": {
          "caseNumber": "رقم القضية",
          "court": "المحكمة المختصة",
          "date": "التاريخ",
          "officer": "المحققين",
          "suspect": "اسم المتهم",
          "suspectId": "رقم الهوية"
        },
        "logo": "",
        "officer": "اسم المحقق",
        "stamp": "قيد التحقيق",
        "subtitle": "ملف تحقيق رسمي مرفوع أمام المحكمة المختصة",
        "suspect": "اسم المتهم",
        "suspectId": "—",
        "suspectStatus": "قيد التحقيق",
        "theme": "classic",
        "title": "ملف قضية جنائية متكاملة #2",
        "watermark": "on"
      },
      "pages": [
        {
          "blocks": [
            {
              "id": "blk_v8rou80",
              "items": [
                {
                  "label": "موقع الضبط",
                  "value": "لوس سانتوس"
                },
                {
                  "label": "توقيت البلاغ",
                  "value": "00:00"
                },
                {
                  "label": "المركبة / اللوحة",
                  "value": "—"
                },
                {
                  "label": "الحالة الميدانية",
                  "value": "موقوف"
                }
              ],
              "title": "بيانات الضبط",
              "type": "kv"
            },
            {
              "content": "تفاصيل عملية الرصد والضبط...",
              "id": "blk_uvsf9tg",
              "title": "شرح الواقعة",
              "type": "text"
            }
          ],
          "category": "محضر ضبط",
          "id": "pg_7uaj3dk",
          "stamp": "سري",
          "stampColor": "red",
          "title": "محضر ضبط ميداني #1"
        },
        {
          "blocks": [
            {
              "id": "blk_0wdp6kl",
              "links": [
                {
                  "kind": "فيديو",
                  "label": "تسجيل الكاميرا (Medal / YouTube)",
                  "url": "https://"
                }
              ],
              "title": "روابط التسجيلات والمستندات",
              "type": "links"
            },
            {
              "caption": "لقطة من الواقعة (ارفع صورة أو الصقها بـ Ctrl+V)",
              "id": "blk_hcr2f34",
              "src": "",
              "tag": "دليل مرئي",
              "type": "image"
            }
          ],
          "category": "أدلة رقمية",
          "id": "pg_l7pcw3h",
          "stamp": "EVIDENCE",
          "stampColor": "blue",
          "title": "مرفقات الأدلة والروابط #2"
        },
        {
          "blocks": [
            {
              "content": "نص الإفادة أو الاعتراف...",
              "id": "blk_pfpv50l",
              "speaker": "إفادة الشاهد / المتهم",
              "type": "quote"
            },
            {
              "content": "ملاحظات جلسة الاستجواب...",
              "id": "blk_n7f8scf",
              "title": "ملاحظات المحقق",
              "type": "text"
            }
          ],
          "category": "استجواب",
          "id": "pg_7mwf7jd",
          "stamp": "معتمد",
          "stampColor": "green",
          "title": "محضر استجواب وشهادة #3"
        },
        {
          "blocks": [
            {
              "id": "blk_d0mrzrl",
              "items": [
                {
                  "label": "التهمة الأولى",
                  "value": "—"
                },
                {
                  "label": "التهمة الثانية",
                  "value": "—"
                },
                {
                  "label": "المطالبة القضائية",
                  "value": "—"
                }
              ],
              "title": "التهم المنسوبة",
              "type": "kv"
            },
            {
              "content": "نلتمس من عدالة المحكمة...",
              "id": "blk_ogbccx5",
              "title": "الطلب الختامي من المحكمة",
              "type": "text"
            }
          ],
          "category": "لائحة اتهام",
          "id": "pg_vrubsvi",
          "stamp": "إحالة للمحكمة",
          "stampColor": "red",
          "title": "لائحة الاتهام والمطالبة #4"
        },
        {
          "blocks": [
            {
              "content": "اكتب تفاصيل ومعلومات هذه الصفحة هنا...",
              "id": "blk_n1lhokt",
              "title": "تفاصيل",
              "type": "text"
            }
          ],
          "category": "محضر",
          "id": "pg_3yvgkyk",
          "stamp": "",
          "stampColor": "red",
          "title": "صفحة جديدة #5"
        },
        {
          "blocks": [
            {
              "content": "اكتب تفاصيل ومعلومات هذه الصفحة هنا...",
              "id": "blk_8utkaju",
              "title": "تفاصيل",
              "type": "text"
            },
            {
              "id": "blk_mb11900",
              "rows": [
                {
                  "asset": "",
                  "account": "",
                  "amount": "",
                  "owner": "",
                  "status": ""
                }
              ],
              "title": "",
              "type": "finance"
            }
          ],
          "category": "محضر",
          "id": "pg_h390eum",
          "stamp": "",
          "stampColor": "red",
          "title": "صفحة جديدة #6"
        }
      ],
      "assignedUserIds": []
    },
    {
      "_updatedAt": 1796249534488,
      "_updatedBy": "cl_g7unt5oc",
      "assignedUserId": "usr_admin",
      "assignedUserIds": [
        "usr_admin",
        "usr_b7nbeh7"
      ],
      "departmentId": "dept_19t1f1p",
      "id": "case_demo_1",
      "isLocked": false,
      "lockedAt": "",
      "lockedBy": "",
      "lockedFromDeptId": "",
      "lockedFromDeptName": "",
      "meta": {
        "agency": "Special Weapons and Tactics",
        "caseNumber": "القوات الخاصة",
        "court": "وزارة العدل",
        "date": "2026/12/01",
        "labels": {
          "caseNumber": "القطاع المسؤول عن القضية",
          "court": "الجهة المسؤولية عن مراجعة القضية",
          "date": "التاريخ",
          "officer": "المحققين",
          "suspect": "اسم المتهم",
          "suspectId": "رقم الهوية"
        },
        "logo": "",
        "officer": "Fahad Mosad / Black Raven",
        "stamp": "قيد التحقيق",
        "subtitle": "المشاركة في اعدام الضابط اصيل الغامدي من القوات الخاصة و تهديد الضابط فهد مساعد بالاعدام",
        "suspect": "دغش بن خالد",
        "suspectId": "",
        "suspectStatus": "قيد التحقيق",
        "theme": "manila-evidence",
        "title": "المشاركة في اعدام عسكري",
        "watermark": "on"
      },
      "pages": [
        {
          "blocks": [
            {
              "id": "blk_demo_1",
              "items": [
                {
                  "label": "موقع القاء القبض",
                  "value": "مبنى قيد الانشاء امام مقهى القطط"
                },
                {
                  "label": "توقيت القاء القبض",
                  "value": "5:00 العصر بتوقيت مكة المكرمة"
                },
                {
                  "label": "المركبة المضبوطة",
                  "value": "دودج باللون الاصفر "
                },
                {
                  "label": "سبب القاء القبض",
                  "value": "تقديم اساءات على العسكري المعدوم و تهديد عسكري بالاختطاف"
                }
              ],
              "title": "المعلومات الميدانية للواقعة",
              "type": "kv"
            },
            {
              "content": "بناءً على البلاغ اللذي ورد من الضابط فهد مساعد بأنه يوجد مواطن بمركبة من نوع دوج باللون الاصفر يقدم اهانات على العسكري اللذي تم اعدامة من قبل العصابات و المافيا الضابط الراحل اصيل الغامدي برتبة ملازم اول من قطاع القوات الخاصة كذلك هدد الشخص الضابط فهد مساعد و ذكر العبارات التالية ( تبي اخطفك الحين - اصيل مات انا ادعس على اصيل وش بتسوي - وش بتسوي تبي اخطفك الحين )\n\nتوجه العسكري بلاك ريفن كذلك نواف الشمري لمساندة الضابط فهد مساعد و بعد مطاردة خلف الشخص استمرت لما يقارب 7 دقائق توجه الشخص لمبنى قيد انشاء امام مقهى القطط و قام باخراج سلاحه واطلاق النار على العساكر وتم اصابته و معالجته ثم نقله للتحقيق وذلك لاعترافه ان له علاقة باعدام الضابط اصيل الغامدي",
              "id": "blk_demo_2",
              "title": "تفاصيل القاء القبض على الشخص",
              "type": "text"
            }
          ],
          "category": "",
          "id": "pg_demo_1",
          "stamp": "",
          "stampColor": "red",
          "title": "آلية القبض على المتهم"
        },
        {
          "blocks": [
            {
              "id": "blk_demo_3",
              "links": [
                {
                  "kind": "فيديو",
                  "label": "تسجيل كاميرا الدورية (Bodycam) لحظة الضبط",
                  "url": "https://medal.tv"
                },
                {
                  "kind": "مستند",
                  "label": "محضر الجرد وتفريغ السجلات",
                  "url": "https://discord.com"
                }
              ],
              "title": "روابط المقاطع والمستندات",
              "type": "links"
            }
          ],
          "category": "ملف ادلة",
          "id": "pg_demo_2",
          "stamp": "",
          "stampColor": "red",
          "title": "ادلة مطاردة الشخص والقاء القبض عليه"
        },
        {
          "blocks": [
            {
              "content": "شاهدت المركبة السوداء تدخل الرصيف الخلفي دون إضاءة، وكان السائق ينقل حقيبتين إلى الصندوق الخلفي قبل وصول الدوريات بدقائق.",
              "id": "blk_demo_5",
              "speaker": "إفادة الشاهد الأول (أفراد الميناء) — الساعة 03:10 ص",
              "type": "quote"
            }
          ],
          "category": "تحقيق",
          "id": "pg_demo_3",
          "stamp": "معتمد",
          "stampColor": "green",
          "title": "محضر الاستجواب وأقوال الشهود"
        },
        {
          "blocks": [
            {
              "id": "blk_demo_6",
              "items": [
                {
                  "label": "التهمة الأولى",
                  "value": "حيازة أسلحة نارية غير مرخصة بقصد التهريب"
                },
                {
                  "label": "التهمة الثانية",
                  "value": "الهروب ومقاومة رجال الأمن أثناء تأدية الواجب"
                },
                {
                  "label": "المطالبة",
                  "value": "العقوبة القصوى + مصادرة المضبوطات"
                }
              ],
              "title": "التهم الموجهة",
              "type": "kv"
            }
          ],
          "category": "لائحة اتهام",
          "id": "pg_demo_4",
          "stamp": "إحالة نهائية",
          "stampColor": "red",
          "title": "لائحة الاتهام والمطالبة القضائية"
        }
      ]
    }
  ]
};
