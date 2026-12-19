import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {latamWelcome} from '../latam-presentation';
import {COUNTRIES,INITIAL_COUNTRIES} from '../country-configuration';
import {radarPublicEnabled} from '../radar/public-visibility';

test('Radar public visibility switch defaults to hidden and can be re-enabled',()=>{
 expect(radarPublicEnabled({})).toBe(false);
 expect(radarPublicEnabled({AD507_RADAR_PUBLIC_ENABLED:'false'})).toBe(false);
 expect(radarPublicEnabled({AD507_RADAR_PUBLIC_ENABLED:'true'})).toBe(true);
});

test('Radar is hidden from public navigation by default and returns with the visibility switch',()=>{
 const html=readFileSync(new URL('../../../index.html',import.meta.url),'utf8');
 expect(html).not.toMatch(/radar/i);
 const previous=process.env.AD507_RADAR_PUBLIC_ENABLED;
 try{
  delete process.env.AD507_RADAR_PUBLIC_ENABLED;
  const welcome=latamWelcome('PA',COUNTRIES,INITIAL_COUNTRIES);
  expect(welcome).not.toContain('latam-radar-link');
  expect(welcome).not.toContain('Explorar Radar');
  process.env.AD507_RADAR_PUBLIC_ENABLED='true';
  const restored=latamWelcome('PA',COUNTRIES,INITIAL_COUNTRIES);
  expect(restored).toContain('latam-radar-link');
  expect(restored).toContain('Explorar Radar');
 }finally{
  if(previous===undefined)delete process.env.AD507_RADAR_PUBLIC_ENABLED;else process.env.AD507_RADAR_PUBLIC_ENABLED=previous;
 }
});
