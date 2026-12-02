import { path as ghostPath } from 'ghost-cursor';

// hard caps so a click never takes "hours"
const MOVE_DELAY_MAX_MS = 120;   // between points
const CLICK_BUDGET_MS = 2000;    // absolute ceiling for one move
let last = { x: 60, y: 60 };

function jitter(box){
  const cx = box.x + box.width/2, cy = box.y + box.height/2;
  const jx = (Math.random()-0.5) * Math.min(box.width*0.4, 16);
  const jy = (Math.random()-0.5) * Math.min(box.height*0.4, 10);
  return { x: cx + jx, y: cy + jy };
}

// read where the element actually is (box model via CDP under boundingBox), then move the capped cursor there
export async function humanClick(page, selectorOrLocator){
  const loc = typeof selectorOrLocator === 'string' ? page.locator(selectorOrLocator).first() : selectorOrLocator;
  await loc.scrollIntoViewIfNeeded().catch(()=>{});
  const box = await loc.boundingBox();
  if(!box) throw new Error('aim: element not visible, no box: '+selectorOrLocator);
  const target = jitter(box);
  const pts = ghostPath(last, target).slice(0, 40); // cap point count
  const t0 = Date.now();
  for(const p of pts){
    if(Date.now()-t0 > CLICK_BUDGET_MS) break; // never exceed the budget
    await page.mouse.move(p.x, p.y);
    await page.waitForTimeout(Math.random()*MOVE_DELAY_MAX_MS);
  }
  await page.mouse.move(target.x, target.y);
  await page.waitForTimeout(40 + Math.random()*120);
  await page.mouse.down(); await page.waitForTimeout(30+Math.random()*60); await page.mouse.up();
  last = target;
  return target;
}

export async function humanClickXY(page, x, y){
  const target = { x, y };
  const pts = ghostPath(last, target).slice(0, 40);
  const t0 = Date.now();
  for(const p of pts){
    if(Date.now()-t0 > CLICK_BUDGET_MS) break;
    await page.mouse.move(p.x, p.y);
    await page.waitForTimeout(Math.random()*MOVE_DELAY_MAX_MS);
  }
  await page.mouse.move(target.x, target.y);
  await page.waitForTimeout(40 + Math.random()*120);
  await page.mouse.down(); await page.waitForTimeout(30+Math.random()*60); await page.mouse.up();
  last = target;
  return target;
}

export async function humanScroll(page, totalDy = 1200){
  let done = 0; const step = 180;
  while(done < totalDy){
    const d = Math.min(step + Math.random()*120, totalDy-done);
    await page.mouse.wheel(0, d); done += d;
    await page.waitForTimeout(120 + Math.random()*260);
  }
}
