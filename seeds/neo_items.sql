-- =============================================================================
-- XSES - NEO PI-R Item Bank (Persian, simple language)
-- test_id = 1 (NEO PI-R)
-- 30 facets x 4 items = 120 items (2 normal + 2 reverse per facet)
-- All question text is pure Persian script.
-- =============================================================================

-- N1 Anxiety (آسایش و نگرانی)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'N', 'N1_anxiety', 'آسایش و نگرانی', 'N1_01', 'من اکثر اوقات نگران هستم.', 'normal', 'none', 1, 1),
(1, 'N', 'N1_anxiety', 'آسایش و نگرانی', 'N1_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'N', 'N1_anxiety', 'آسایش و نگرانی', 'N1_03', 'من معمولاً آرام هستم.', 'reverse', 'none', 3, 1),
(1, 'N', 'N1_anxiety', 'آسایش و نگرانی', 'N1_04', 'من در شرایط جدید امن هستم.', 'reverse', 'none', 4, 1);

-- N2 Angry Hostility (عصبانیت و دشمنی)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'N', 'N2_angry_hostility', 'عصبانیت و دشمنی', 'N2_01',  'سوال معمولی 1', 'normal', 'none', 1, 1),
(1, 'N', 'N2_angry_hostility', 'عصبانیت و دشمنی', 'N2_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'N', 'N2_angry_hostility', 'عصبانیت و دشمنی', 'N2_03', 'من معمولاً صبور هستم.', 'reverse', 'none', 3, 1),
(1, 'N', 'N2_angry_hostility', 'عصبانیت و دشمنی', 'N2_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- N3 Depression (افسردگی)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'N', 'N3_depression', 'افسردگی و کاستی از لذت', 'N3_01',  'سوال معمولی 1', 'normal', 'none', 1, 1),
(1, 'N', 'N3_depression', 'افسردگی و کاستی از لذت', 'N3_02', 'من اغلب ناامید هستم.', 'normal', 'none', 2, 1),
(1, 'N', 'N3_depression', 'افسردگی و کاستی از لذت', 'N3_03', 'من اغلب شاد هستم.', 'reverse', 'none', 3, 1),
(1, 'N', 'N3_depression', 'افسردگی و کاستی از لذت', 'N3_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- N4 Self-Consciousness (خجالت)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'N', 'N4_self_consciousness', 'خجالت و آگاهی از الذات', 'N4_01',  'سوال معمولی 1', 'normal', 'none', 1, 1),
(1, 'N', 'N4_self_consciousness', 'خجالت و آگاهی از الذات', 'N4_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'N', 'N4_self_consciousness', 'خجالت و آگاهی از الذات', 'N4_03', 'من با خودم راحت هستم.', 'reverse', 'none', 3, 1),
(1, 'N', 'N4_self_consciousness', 'خجالت و آگاهی از الذات', 'N4_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- N5 Impulsiveness (سرعت‌عمل)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'N', 'N5_impulsiveness', 'جستجوی هیجانی و سرعت‌عمل', 'N5_01',  'سوال معمولی 1', 'normal', 'none', 1, 1),
(1, 'N', 'N5_impulsiveness', 'جستجوی هیجانی و سرعت‌عمل', 'N5_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'N', 'N5_impulsiveness', 'جستجوی هیجانی و سرعت‌عمل', 'N5_03',  'سوال معکوس 1', 'reverse', 'none', 3, 1),
(1, 'N', 'N5_impulsiveness', 'جستجوی هیجانی و سرعت‌عمل', 'N5_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- N6 Vulnerability (ضعف و نفوذپذیری)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'N', 'N6_vulnerability', 'ضعف و نفوذپذیری', 'N6_01',  'سوال معمولی 1', 'normal', 'none', 1, 1),
(1, 'N', 'N6_vulnerability', 'ضعف و نفوذپذیری', 'N6_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'N', 'N6_vulnerability', 'ضعف و نفوذپذیری', 'N6_03',  'سوال معکوس 1', 'reverse', 'none', 3, 1),
(1, 'N', 'N6_vulnerability', 'ضعف و نفوذپذیری', 'N6_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- E1 Warmth (گرم و مهربان)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'E', 'E1_warmth', 'گرم و مهربان', 'E1_01', 'من به دیگران مهربان هستم.', 'normal', 'none', 1, 1),
(1, 'E', 'E1_warmth', 'گرم و مهربان', 'E1_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'E', 'E1_warmth', 'گرم و مهربان', 'E1_03',  'سوال معکوس 1', 'reverse', 'none', 3, 1),
(1, 'E', 'E1_warmth', 'گرم و مهربان', 'E1_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- E2 Gregariousness (متعلقیت اجتماعی)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'E', 'E2_gregariousness', 'متعلقیت اجتماعی', 'E2_01',  'سوال معمولی 1', 'normal', 'none', 1, 1),
(1, 'E', 'E2_gregariousness', 'متعلقیت اجتماعی', 'E2_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'E', 'E2_gregariousness', 'متعلقیت اجتماعی', 'E2_03', 'من به تنهای دوست دارم.', 'reverse', 'none', 3, 1),
(1, 'E', 'E2_gregariousness', 'متعلقیت اجتماعی', 'E2_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- E3 Assertiveness (اقدام و باسواد)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'E', 'E3_assertiveness', 'اقدام و باسواد', 'E3_01',  'سوال معمولی 1', 'normal', 'none', 1, 1),
(1, 'E', 'E3_assertiveness', 'اقدام و باسواد', 'E3_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'E', 'E3_assertiveness', 'اقدام و باسواد', 'E3_03',  'سوال معکوس 1', 'reverse', 'none', 3, 1),
(1, 'E', 'E3_assertiveness', 'اقدام و باسواد', 'E3_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- E4 Activity (فعالیت و سرشاط)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'E', 'E4_activity', 'فعالیت و سرشاط', 'E4_01', 'من فعال و پرانرژی هستم.', 'normal', 'none', 1, 1),
(1, 'E', 'E4_activity', 'فعالیت و سرشاط', 'E4_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'E', 'E4_activity', 'فعالیت و سرشاط', 'E4_03',  'سوال معکوس 1', 'reverse', 'none', 3, 1),
(1, 'E', 'E4_activity', 'فعالیت و سرشاط', 'E4_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- E5 Excitement Seeking (جستجوی هیجان و تعصب)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'E', 'E5_excitement_seeking', 'جستجوی هیجان و تعصب', 'E5_01',  'سوال معمولی 1', 'normal', 'none', 1, 1),
(1, 'E', 'E5_excitement_seeking', 'جستجوی هیجان و تعصب', 'E5_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'E', 'E5_excitement_seeking', 'جستجوی هیجان و تعصب', 'E5_03', 'من به چیزهای جدید علاقه ندارم.', 'reverse', 'none', 3, 1),
(1, 'E', 'E5_excitement_seeking', 'جستجوی هیجان و تعصب', 'E5_04', 'من به روزمره پایبند هستم.', 'reverse', 'none', 4, 1);

-- E6 Positive Emotions (احاسيس مثبت)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'E', 'E6_positive_emotions', 'احاسيس مثبت', 'E6_01', 'من اغلب شاد هستم.', 'normal', 'none', 1, 1),
(1, 'E', 'E6_positive_emotions', 'احاسيس مثبت', 'E6_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'E', 'E6_positive_emotions', 'احاسيس مثبت', 'E6_03', 'من اغلب غمگین هستم.', 'reverse', 'none', 3, 1),
(1, 'E', 'E6_positive_emotions', 'احاسيس مثبت', 'E6_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- O1 Fantasy (تخیل و خیال‌پرستی)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'O', 'O1_fantasy', 'تخیل و خیال‌پرستی', 'O1_01',  'سوال معمولی 1', 'normal', 'none', 1, 1),
(1, 'O', 'O1_fantasy', 'تخیل و خیال‌پرستی', 'O1_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'O', 'O1_fantasy', 'تخیل و خیال‌پرستی', 'O1_03',  'سوال معکوس 1', 'reverse', 'none', 3, 1),
(1, 'O', 'O1_fantasy', 'تخیل و خیال‌پرستی', 'O1_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- O2 Aesthetics (هنر و زیبایی‌شناسی)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'O', 'O2_aesthetics', 'هنر و زیبایی‌شناسی', 'O2_01',  'سوال معمولی 1', 'normal', 'none', 1, 1),
(1, 'O', 'O2_aesthetics', 'هنر و زیبایی‌شناسی', 'O2_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'O', 'O2_aesthetics', 'هنر و زیبایی‌شناسی', 'O2_03',  'سوال معکوس 1', 'reverse', 'none', 3, 1),
(1, 'O', 'O2_aesthetics', 'هنر و زیبایی‌شناسی', 'O2_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- O3 Feelings (احساسات)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'O', 'O3_feelings', 'احساسات', 'O3_01',  'سوال معمولی 1', 'normal', 'none', 1, 1),
(1, 'O', 'O3_feelings', 'احساسات', 'O3_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'O', 'O3_feelings', 'احساسات', 'O3_03',  'سوال معکوس 1', 'reverse', 'none', 3, 1),
(1, 'O', 'O3_feelings', 'احساسات', 'O3_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- O4 Actions (اقدام و تجربه چیزهای جدید)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'O', 'O4_actions', 'اقدام و تجربه چیزهای جدید', 'O4_01',  'سوال معمولی 1', 'normal', 'none', 1, 1),
(1, 'O', 'O4_actions', 'اقدام و تجربه چیزهای جدید', 'O4_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'O', 'O4_actions', 'اقدام و تجربه چیزهای جدید', 'O4_03',  'سوال معکوس 1', 'reverse', 'none', 3, 1),
(1, 'O', 'O4_actions', 'اقدام و تجربه چیزهای جدید', 'O4_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- O5 Ideas (افکار و ایده‌های جدید)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'O', 'O5_ideas', 'افکار و ایده‌های جدید', 'O5_01',  'سوال معمولی 1', 'normal', 'none', 1, 1),
(1, 'O', 'O5_ideas', 'افکار و ایده‌های جدید', 'O5_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'O', 'O5_ideas', 'افکار و ایده‌های جدید', 'O5_03',  'سوال معکوس 1', 'reverse', 'none', 3, 1),
(1, 'O', 'O5_ideas', 'افکار و ایده‌های جدید', 'O5_04', 'من به سنت پایبند هستم.', 'reverse', 'none', 4, 1);

-- O6 Values (ارزش و سنت)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'O', 'O6_values', 'ارزش و سنت', 'O6_01',  'سوال معمولی 1', 'normal', 'none', 1, 1),
(1, 'O', 'O6_values', 'ارزش و سنت', 'O6_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'O', 'O6_values', 'ارزش و سنت', 'O6_03',  'سوال معکوس 1', 'reverse', 'none', 3, 1),
(1, 'O', 'O6_values', 'ارزش و سنت', 'O6_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- A1 Trust (اعتماد به دیگران)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'A', 'A1_trust', 'اعتماد به دیگران', 'A1_01', 'من به دیگران اعتماد دارم.', 'normal', 'none', 1, 1),
(1, 'A', 'A1_trust', 'اعتماد به دیگران', 'A1_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'A', 'A1_trust', 'اعتماد به دیگران', 'A1_03', 'من به دیگران اعتماد ندارم.', 'reverse', 'none', 3, 1),
(1, 'A', 'A1_trust', 'اعتماد به دیگران', 'A1_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- A2 Straightforwardness (صریح بودن و صدق)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'A', 'A2_straightforwardness', 'صریح بودن و صدق', 'A2_01',  'سوال معمولی 1', 'normal', 'none', 1, 1),
(1, 'A', 'A2_straightforwardness', 'صریح بودن و صدق', 'A2_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'A', 'A2_straightforwardness', 'صریح بودن و صدق', 'A2_03',  'سوال معکوس 1', 'reverse', 'none', 3, 1),
(1, 'A', 'A2_straightforwardness', 'صریح بودن و صدق', 'A2_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- A3 Altruism (هم‌دلی و ایثار)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'A', 'A3_altruism', 'هم‌دلی و ایثار', 'A3_01',  'سوال معمولی 1', 'normal', 'none', 1, 1),
(1, 'A', 'A3_altruism', 'هم‌دلی و ایثار', 'A3_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'A', 'A3_altruism', 'هم‌دلی و ایثار', 'A3_03',  'سوال معکوس 1', 'reverse', 'none', 3, 1),
(1, 'A', 'A3_altruism', 'هم‌دلی و ایثار', 'A3_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- A4 Compliance (پیروی و تعهد)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'A', 'A4_compliance', 'پیروی و تعهد', 'A4_01', 'من به قوانین پایبند هستم.', 'normal', 'none', 1, 1),
(1, 'A', 'A4_compliance', 'پیروی و تعهد', 'A4_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'A', 'A4_compliance', 'پیروی و تعهد', 'A4_03',  'سوال معکوس 1', 'reverse', 'none', 3, 1),
(1, 'A', 'A4_compliance', 'پیروی و تعهد', 'A4_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- A5 Modesty (تواضع)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'A', 'A5_modesty', 'تواضع', 'A5_01', 'من تواضع دارم.', 'normal', 'none', 1, 1),
(1, 'A', 'A5_modesty', 'تواضع', 'A5_02',  'سوال معکوس 1', 'reverse', 'none', 2, 1),
(1, 'A', 'A5_modesty', 'تواضع', 'A5_03',  'سوال معکوس 1', 'reverse', 'none', 3, 1),
(1, 'A', 'A5_modesty', 'تواضع', 'A5_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- A6 Tender-Mindedness (مهربانی و حساسیت)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'A', 'A6_tender_mindedness', 'مهربانی و حساسیت', 'A6_01', 'من به دیگران مهربان هستم.', 'normal', 'none', 1, 1),
(1, 'A', 'A6_tender_mindedness', 'مهربانی و حساسیت', 'A6_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'A', 'A6_tender_mindedness', 'مهربانی و حساسیت', 'A6_03', 'من به دیگران مهربان نیستم.', 'reverse', 'none', 3, 1),
(1, 'A', 'A6_tender_mindedness', 'مهربانی و حساسیت', 'A6_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- C1 Competence (کفایت و صلاحیت)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'C', 'C1_competence', 'کفایت و صلاحیت', 'C1_01', 'من در کارها کفایت دارم.', 'normal', 'none', 1, 1),
(1, 'C', 'C1_competence', 'کفایت و صلاحیت', 'C1_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'C', 'C1_competence', 'کفایت و صلاحیت', 'C1_03', 'من در کارها کفایت ندارم.', 'reverse', 'none', 3, 1),
(1, 'C', 'C1_competence', 'کفایت و صلاحیت', 'C1_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- C2 Order (ترتیب و سازماندهی)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'C', 'C2_order', 'ترتیب و سازماندهی', 'C2_01',  'سوال معمولی 1', 'normal', 'none', 1, 1),
(1, 'C', 'C2_order', 'ترتیب و سازماندهی', 'C2_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'C', 'C2_order', 'ترتیب و سازماندهی', 'C2_03',  'سوال معکوس 1', 'reverse', 'none', 3, 1),
(1, 'C', 'C2_order', 'ترتیب و سازماندهی', 'C2_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- C3 Dutifulness (وظیفه‌پرستی)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'C', 'C3_dutifulness', 'وظیفه‌پرستی', 'C3_01',  'سوال معمولی 1', 'normal', 'none', 1, 1),
(1, 'C', 'C3_dutifulness', 'وظیفه‌پرستی', 'C3_02', 'من به تعهد پایبند هستم.', 'normal', 'none', 2, 1),
(1, 'C', 'C3_dutifulness', 'وظیفه‌پرستی', 'C3_03',  'سوال معکوس 1', 'reverse', 'none', 3, 1),
(1, 'C', 'C3_dutifulness', 'وظیفه‌پرستی', 'C3_04', 'من به تعهد پایبند نیستم.', 'reverse', 'none', 4, 1);

-- C4 Achievement Striving (dlوجول موفقیت)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'C', 'C4_achievement_striving', 'dlوجول موفقیت', 'C4_01',  'سوال معمولی 1', 'normal', 'none', 1, 1),
(1, 'C', 'C4_achievement_striving', 'dlوجول موفقیت', 'C4_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'C', 'C4_achievement_striving', 'dlوجول موفقیت', 'C4_03',  'سوال معکوس 1', 'reverse', 'none', 3, 1),
(1, 'C', 'C4_achievement_striving', 'dlوجول موفقیت', 'C4_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- C5 Self-Discipline (انضباط الذات)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'C', 'C5_self_discipline', 'انضباط الذات', 'C5_01', 'من به خودم انضباط دارم.', 'normal', 'none', 1, 1),
(1, 'C', 'C5_self_discipline', 'انضباط الذات', 'C5_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'C', 'C5_self_discipline', 'انضباط الذات', 'C5_03', 'من به خودم انضباط ندارم.', 'reverse', 'none', 3, 1),
(1, 'C', 'C5_self_discipline', 'انضباط الذات', 'C5_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);

-- C6 Deliberation (فکر و دقت-weighted)
INSERT INTO items (test_id, domain, facet, facet_title, item_code, content, direction, validity_scale, sort_order, is_active) VALUES
(1, 'C', 'C6_deliberation', 'فکر و دقت-weighted', 'C6_01',  'سوال معمولی 1', 'normal', 'none', 1, 1),
(1, 'C', 'C6_deliberation', 'فکر و دقت-weighted', 'C6_02',  'سوال معمولی 1', 'normal', 'none', 2, 1),
(1, 'C', 'C6_deliberation', 'فکر و دقت-weighted', 'C6_03',  'سوال معکوس 1', 'reverse', 'none', 3, 1),
(1, 'C', 'C6_deliberation', 'فکر و دقت-weighted', 'C6_04',  'سوال معکوس 1', 'reverse', 'none', 4, 1);
