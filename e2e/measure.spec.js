const { test } = require('@playwright/test');

test('measure the Projects tab', async ({ page, request }) => {
  const css = await (await request.get('/style.css')).text();
  console.log('SERVED CSS HAS THE 110px FIX: ' + css.includes('var(--kpi-h) - 110px'));

  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1500);

  const info = await page.evaluate(() => {
    const de = document.documentElement;
    const main = document.querySelector('main');
    const cs = main ? getComputedStyle(main) : null;
    const rows = [...document.body.querySelectorAll('*')]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.bottom > de.clientHeight - 40 && r.height > 0 && r.height < 400;
      })
      .slice(0, 12)
      .map((e) => {
        const r = e.getBoundingClientRect();
        return e.tagName + '.' + String(e.className).slice(0, 40) + ' top=' + Math.round(r.top) + ' bottom=' + Math.round(r.bottom) + ' h=' + Math.round(r.height);
      });
    const box = (sel) => {
      const e = document.querySelector(sel);
      if (!e) return sel + ': not found';
      const r = e.getBoundingClientRect();
      return sel + ': top=' + Math.round(r.top) + ' h=' + Math.round(r.height);
    };
    return {
      client: de.clientHeight,
      scroll: de.scrollHeight,
      mainClass: main ? main.className : 'no main',
      topH: getComputedStyle(de).getPropertyValue('--top-h'),
      tableH: cs ? cs.getPropertyValue('--table-h') : '',
      kpiH: cs ? cs.getPropertyValue('--kpi-h') : '',
      boxes: [box('.sticky-top'), box('.kpis'), box('.search-row'), box('.table-wrap'), box('.status-row'), box('main'), box('.filters')],
      lowest: rows,
    };
  });
  console.log(JSON.stringify(info, null, 2));
});