// Fake data so the UI works without any Hubstaff credentials.
// Shape matches what hubstaff.js getDashboard() returns.

// Generic demo people — used only when USE_MOCK=true. Real names/projects come
// from the Hubstaff API at runtime and are never stored in this repo.
const PEOPLE = [
  ["Alex Morgan", "Website"],
  ["Jordan Lee", "Mobile App"],
  ["Sam Carter", "Dashboard"],
  ["Taylor Reed", "Platform"],
  ["Chris Bailey", "Marketing Site"],
  ["Robin Shaw", "Analytics"],
  ["Jamie Fox", "Internal Tools"],
  ["Pat Quinn", "Infrastructure"],
];

function rng(seed) {
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
}

export function getMockDashboard() {
  const minute = Math.floor(Date.now() / 60000);
  const todayIdx = (new Date().getDay() + 6) % 7; // 0 = Mon

  const people = PEOPLE.map(([name, project], i) => {
    const online = rng(minute + i * 7) > 0.25;

    const week = Array.from({ length: 7 }, (_, d) => {
      if (d > todayIdx) return { activity: 0, hours: 0, future: true };
      const worked = rng(i * 100 + d * 13) > 0.15;
      return {
        activity: worked ? Math.round(rng(i * 31 + d * 17) * 55 + 30) : 0,
        hours: worked ? +(rng(i * 53 + d * 19) * 8).toFixed(2) : 0,
        future: false,
      };
    });

    const today = week[todayIdx] || { activity: 0, hours: 0 };
    if (!online) today.hours = today.hours; // offline can still have earlier hours
    const weekHours = +week.reduce((s, d) => s + d.hours, 0).toFixed(2);
    const active = week.filter((d) => d.hours > 0);
    const weekActivity = active.length
      ? Math.round(active.reduce((s, d) => s + d.activity, 0) / active.length)
      : 0;

    return {
      id: i + 1,
      name,
      avatar: null,
      online,
      project,
      lastActive: online ? new Date().toISOString() : null,
      today: { activity: today.activity, hours: today.hours },
      weekTotal: { activity: weekActivity, hours: weekHours },
      week,
    };
  });

  return { source: "mock", updatedAt: new Date().toISOString(), people };
}

export function getMockReport(monthStr) {
  const now = new Date();
  const month = /^\d{4}-\d{2}$/.test(monthStr || "")
    ? monthStr
    : now.toISOString().slice(0, 7);
  const [y, m] = month.split("-").map(Number);
  const seedBase = y * 100 + m;

  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();

  // extra projects so some people split their month across several projects
  const EXTRA = ["Website", "Mobile App", "Dashboard", "Platform", "Analytics", "Internal Tools", "Infrastructure", "API"];

  const people = PEOPLE.map(([name, project], i) => {
    // this person's project pool: their main one, plus a couple more for most people
    const pool = [project];
    const nExtra = Math.floor(rng(seedBase + i * 5) * 3); // 0..2 extra projects
    for (let k = 0; k < nExtra; k++) {
      const cand = EXTRA[(i + k * 3 + 1) % EXTRA.length];
      if (!pool.includes(cand)) pool.push(cand);
    }
    const projAgg = new Map(); // name -> { hours, actH, days }

    const perDay = [];
    for (let day = 1; day <= lastDay; day++) {
      const dow = new Date(Date.UTC(y, m - 1, day)).getUTCDay(); // 0=Sun..6=Sat
      const weekend = dow === 0 || dow === 6;
      const worked = !weekend && rng(seedBase + i * 7 + day * 3) > 0.18;
      const hours = worked ? +(rng(seedBase + i * 11 + day) * 5 + 3).toFixed(2) : 0;
      const activity = worked ? Math.round(rng(seedBase + i * 13 + day * 2) * 55 + 35) : 0;
      perDay.push({ day, hours, activity });
      if (worked) {
        const pj = pool[Math.floor(rng(seedBase + i * 17 + day * 7) * pool.length)];
        const pa = projAgg.get(pj) || { hours: 0, actH: 0, days: 0 };
        pa.hours += hours;
        pa.actH += activity * hours;
        pa.days += 1;
        projAgg.set(pj, pa);
      }
    }
    const workedDays = perDay.filter((d) => d.hours > 0);
    const hours = +workedDays.reduce((s, d) => s + d.hours, 0).toFixed(2);
    const activity = workedDays.length
      ? Math.round(workedDays.reduce((s, d) => s + d.activity * d.hours, 0) / (hours || 1))
      : 0;
    const projects = [...projAgg.entries()]
      .map(([pname, pa]) => ({
        name: pname,
        hours: +pa.hours.toFixed(2),
        activity: pa.hours ? Math.round(pa.actH / pa.hours) : 0,
        days: pa.days,
      }))
      .sort((a, b) => b.hours - a.hours);
    const topProj = projects[0] ? projects[0].name : project;
    return { id: i + 1, name, avatar: null, hours, activity, days: workedDays.length, project: topProj, projects, daily: perDay };
  });

  return { source: "mock", month, updatedAt: now.toISOString(), people };
}
