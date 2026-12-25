// Run from the repository root with node --import tsx --test apps/web/test/navigation.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const { navigation, currentTab } = require('../src/components/navigation.ts');

const common = ['/', '/gallery', '/analytics'];
const staff = [...common, '/reports'];
const supervision = [...staff, '/sports', '/competitions', '/applications', '/gym'];
const management = [...staff, '/sports', '/competitions', '/admin/users', '/admin/summary',
  '/admin/import', '/admin/history', '/admin/setup', '/admin/od'];
const expected = {
  DIRECTOR: [...new Set([...management, ...supervision, '/gym/exercises', '/overview',
    '/intelligence', '/settings', '/admin/audit'])],
  ADMIN: management,
  HOD: [...supervision, '/intelligence', '/overview'],
  COACH: supervision,
  GYM_TRAINER: [...staff, '/gym', '/gym/exercises'],
  STUDENT: [...common, '/applications', '/my-sports', '/my-gym'],
};
for (const [role, paths] of Object.entries(expected)) {
  test(role + ' destinations and active tab', () => {
    const sections = navigation(role);
    const tabs = sections.flatMap(section => section.tabs);
    assert.deepEqual(tabs.map(([path]) => path).sort(), paths.slice().sort());
    for (const tab of tabs) assert.equal(currentTab(sections, tab[0]), tab);
    assert.equal(sections[0].label, 'Dashboard');
    if (role === 'DIRECTOR') assert.equal(sections.length, 7);
    if (paths.includes('/sports')) assert.equal(currentTab(sections, '/sessions/new')[0], '/sports');
    if (paths.includes('/gym')) assert.equal(currentTab(sections, '/gym/athletes/123')[0], '/gym');
  });
}
