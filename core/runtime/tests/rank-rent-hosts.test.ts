import { expect, test } from 'bun:test';
import { isRankRentAccountHost, rankRentAccountHosts } from '../rank-rent/hosts';

test('Rank & Rent está disponible en Direcciones507 (incluido cuenta.) y en Direcciones LATAM', () => {
  for (const host of ['direcciones.lat', 'direcciones507.com', 'www.direcciones507.com', 'cuenta.direcciones507.com'])
    expect(isRankRentAccountHost(host)).toBe(true);
  expect(rankRentAccountHosts.length).toBe(4);
});

test('Rank & Rent no se expone en otros hosts', () => {
  for (const host of ['radar.direcciones.lat', 'evil.example', 'cuenta.direcciones507.com.evil.example', ''])
    expect(isRankRentAccountHost(host)).toBe(false);
});
