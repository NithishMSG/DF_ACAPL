-- =====================================================================
-- Data Filtering: makes the new table look like the app expects.
-- Nothing in your table is changed or deleted. This only creates VIEWS
-- (ready-made read-only tables). Safe to run again: it replaces its own views.
--
-- Ready to run: database acapl_po and table sample are already filled in.
--
-- What the views do:
--   * keep the SAME column names as your table (Job-Code No., Customer Name, ...)
--   * turn the text amounts (Order Amt., Billed Amt., Un-Billed Amt., Expired Amt.) into real numbers
--   * turn the text dates (Order Date, Due Date) into real dates (day-Mon-yy like 11-Jun-24 and other usual forms)
--   * Project Manager shows letters only: dates, numbers and symbols are removed (your table is not changed; needs MySQL 8)
--   * give one view per financial year (projects_2025_26 ...), found from the end of the
--     Job-Code No., e.g. ACAPL/78/14-15 -> 2014-15
--   * leave out rows that are not projects (Job-Code No. not like ACAPL/number/yy-yy)
--   * are READ-ONLY (see the LIMIT line): the Entry tab cannot change or delete anything in your table
-- =====================================================================
USE acapl_po;

CREATE OR REPLACE VIEW `v_all_projects` AS
SELECT
  `Sl.`,
  TRIM(`Job-Code No.`) AS `Job-Code No.`,
  `Prefix`,
  `Number`,
  `Suffix`,
  `Job-Code Desc`,
  `Customer Name`,
  `End User`,
  `Start Month/Year`,
  `Segment`,
  `Division`,
  `Job-Code Type`,
  `Order No.`,
  COALESCE(STR_TO_DATE(TRIM(`Order Date`), '%d-%b-%Y'), STR_TO_DATE(TRIM(`Order Date`), '%d-%b-%y'), STR_TO_DATE(TRIM(`Order Date`), '%d-%m-%Y'), STR_TO_DATE(TRIM(`Order Date`), '%d/%m/%Y'), STR_TO_DATE(TRIM(`Order Date`), '%Y-%m-%d')) AS `Order Date`,
  CASE WHEN REPLACE(TRIM(`Order Amt.`), ',', '') REGEXP '^-?[0-9]+([.][0-9]+)?$' THEN CAST(REPLACE(TRIM(`Order Amt.`), ',', '') AS DECIMAL(18,2)) END AS `Order Amt.`,
  CASE WHEN REPLACE(TRIM(`Billed Amt.`), ',', '') REGEXP '^-?[0-9]+([.][0-9]+)?$' THEN CAST(REPLACE(TRIM(`Billed Amt.`), ',', '') AS DECIMAL(18,2)) END AS `Billed Amt.`,
  CASE WHEN REPLACE(TRIM(`Un-Billed Amt.`), ',', '') REGEXP '^-?[0-9]+([.][0-9]+)?$' THEN CAST(REPLACE(TRIM(`Un-Billed Amt.`), ',', '') AS DECIMAL(18,2)) END AS `Un-Billed Amt.`,
  CASE WHEN REPLACE(TRIM(`Expired Amt.`), ',', '') REGEXP '^-?[0-9]+([.][0-9]+)?$' THEN CAST(REPLACE(TRIM(`Expired Amt.`), ',', '') AS DECIMAL(18,2)) END AS `Expired Amt.`,
  `Payment Terms`,
  `LD`,
  `Profit %`,
  `Over-Head Charges`,
  COALESCE(STR_TO_DATE(TRIM(`Due Date`), '%d-%b-%Y'), STR_TO_DATE(TRIM(`Due Date`), '%d-%b-%y'), STR_TO_DATE(TRIM(`Due Date`), '%d-%m-%Y'), STR_TO_DATE(TRIM(`Due Date`), '%d/%m/%Y'), STR_TO_DATE(TRIM(`Due Date`), '%Y-%m-%d')) AS `Due Date`,
  NULLIF(TRIM(REGEXP_REPLACE(REGEXP_REPLACE(REGEXP_REPLACE(REGEXP_REPLACE(REGEXP_REPLACE(`Project Manager`, '[0-9]{1,2}(st|nd|rd|th)?[ ./-]*(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t|tember)?|oct(ober)?|nov(ember)?|dec(ember)?)([^a-z0-9]*[0-9]{2,4}|(?![a-z]))', ' ', 1, 0, 'i'), '(?<![a-z])(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t|tember)?|oct(ober)?|nov(ember)?|dec(ember)?)[ ./,-]*[0-9]{1,4}(st|nd|rd|th)?([ ,./-]+[0-9]{2,4})?', ' ', 1, 0, 'i'), '[0-9]+(st|nd|rd|th)(?![a-z])', ' ', 1, 0, 'i'), '(?<![a-z])(dated|date|dt)(?![a-z])', ' ', 1, 0, 'i'), '[^a-z]+', ' ', 1, 0, 'i')), '') AS `Project Manager`,
  `Sales Exec.`,
  `Executive Emails`,
  `Caution Email Sent`,
  `Planning Remarks`,
  `Job-Code Completed`,
  `Project Engineer`,
  `Design Engineer`,
  `Design Duration`,
  `Design Due Date`,
  `Design Remarks`,
  `Design Status`,
  `Procurement Duration`,
  `Procurement Due Date`,
  `Procurement Remarks`,
  `Procurement Status`,
  `MFC Duration`,
  `MFC Due Date`,
  `MFC Remarks`,
  `Commissioning Duration`,
  `Commissioning Due Date`,
  `Commissioning Remarks`,
  `Billing Plan`,
  `AMC Type`,
  `AMC Start Date`,
  `AMC Duration`,
  `AMC Remarks`,
  `Commercial Remarks`,
  `Country`
FROM `sample`
WHERE TRIM(`Job-Code No.`) REGEXP '^ACAPL/[0-9]+/[0-9]{2}-[0-9]{2}$'
LIMIT 18446744073709551615;   -- this line makes the views READ-ONLY: nothing can be changed or deleted through them

CREATE OR REPLACE VIEW `projects_2027_28` AS SELECT * FROM `v_all_projects` WHERE `Job-Code No.` LIKE 'ACAPL/%/27-28';
CREATE OR REPLACE VIEW `projects_2026_27` AS SELECT * FROM `v_all_projects` WHERE `Job-Code No.` LIKE 'ACAPL/%/26-27';
CREATE OR REPLACE VIEW `projects_2025_26` AS SELECT * FROM `v_all_projects` WHERE `Job-Code No.` LIKE 'ACAPL/%/25-26';
CREATE OR REPLACE VIEW `projects_2024_25` AS SELECT * FROM `v_all_projects` WHERE `Job-Code No.` LIKE 'ACAPL/%/24-25';
CREATE OR REPLACE VIEW `projects_2023_24` AS SELECT * FROM `v_all_projects` WHERE `Job-Code No.` LIKE 'ACAPL/%/23-24';
CREATE OR REPLACE VIEW `projects_2022_23` AS SELECT * FROM `v_all_projects` WHERE `Job-Code No.` LIKE 'ACAPL/%/22-23';
CREATE OR REPLACE VIEW `projects_2021_22` AS SELECT * FROM `v_all_projects` WHERE `Job-Code No.` LIKE 'ACAPL/%/21-22';
CREATE OR REPLACE VIEW `projects_2020_21` AS SELECT * FROM `v_all_projects` WHERE `Job-Code No.` LIKE 'ACAPL/%/20-21';
CREATE OR REPLACE VIEW `projects_2019_20` AS SELECT * FROM `v_all_projects` WHERE `Job-Code No.` LIKE 'ACAPL/%/19-20';
CREATE OR REPLACE VIEW `projects_2018_19` AS SELECT * FROM `v_all_projects` WHERE `Job-Code No.` LIKE 'ACAPL/%/18-19';
CREATE OR REPLACE VIEW `projects_2017_18` AS SELECT * FROM `v_all_projects` WHERE `Job-Code No.` LIKE 'ACAPL/%/17-18';
CREATE OR REPLACE VIEW `projects_2016_17` AS SELECT * FROM `v_all_projects` WHERE `Job-Code No.` LIKE 'ACAPL/%/16-17';
CREATE OR REPLACE VIEW `projects_2015_16` AS SELECT * FROM `v_all_projects` WHERE `Job-Code No.` LIKE 'ACAPL/%/15-16';
CREATE OR REPLACE VIEW `projects_2014_15` AS SELECT * FROM `v_all_projects` WHERE `Job-Code No.` LIKE 'ACAPL/%/14-15';
CREATE OR REPLACE VIEW `projects_2013_14` AS SELECT * FROM `v_all_projects` WHERE `Job-Code No.` LIKE 'ACAPL/%/13-14';
CREATE OR REPLACE VIEW `projects_2012_13` AS SELECT * FROM `v_all_projects` WHERE `Job-Code No.` LIKE 'ACAPL/%/12-13';
CREATE OR REPLACE VIEW `projects_2011_12` AS SELECT * FROM `v_all_projects` WHERE `Job-Code No.` LIKE 'ACAPL/%/11-12';
CREATE OR REPLACE VIEW `projects_2010_11` AS SELECT * FROM `v_all_projects` WHERE `Job-Code No.` LIKE 'ACAPL/%/10-11';

-- ---------------------------------------------------------------------
-- CHECKS (look at the result grids after running):
-- 1) projects found per financial year. If a year you expect is missing, tell me.
SELECT SUBSTRING_INDEX(`Job-Code No.`, '/', -1) AS financial_year, COUNT(*) AS projects
FROM `v_all_projects` GROUP BY financial_year ORDER BY financial_year;
-- 2) rows of the table that were left out because the Job-Code No. is not a project code
SELECT `Job-Code No.`, `Customer Name` FROM `sample`
WHERE TRIM(`Job-Code No.`) NOT REGEXP '^ACAPL/[0-9]+/[0-9]{2}-[0-9]{2}$' OR `Job-Code No.` IS NULL LIMIT 50;
-- 3) the different Procurement Status values and how many projects have each
SELECT COALESCE(NULLIF(TRIM(`Procurement Status`), ''), '(empty)') AS procurement_status, COUNT(*) AS projects
FROM `v_all_projects` GROUP BY 1 ORDER BY 2 DESC;
-- 4) Project Manager: what is typed in the table, and what the app now shows
SELECT DISTINCT s.`Project Manager` AS typed_in_table, v.`Project Manager` AS shown_in_app
FROM `sample` s JOIN `v_all_projects` v ON v.`Sl.` = s.`Sl.`
WHERE COALESCE(TRIM(s.`Project Manager`), '') <> '' ORDER BY 1;
