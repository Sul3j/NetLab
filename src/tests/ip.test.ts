import { describe, expect, it } from 'vitest';
import { cidr, hostAddressProblem, ipClass, ipToStr, maskToPrefix, parseIp, parseMask, parseVlanList, prefixToMask } from '../engine/ip';

describe('obliczenia podsieci', () => {
  it('parsuje i formatuje adresy', () => {
    expect(ipToStr(parseIp('192.168.1.10')!)).toBe('192.168.1.10');
    expect(parseIp('256.1.1.1')).toBeNull();
    expect(parseIp('10.0.0')).toBeNull();
  });

  it('maska: zapis kropkowy, /prefiks i sam prefiks', () => {
    expect(parseMask('255.255.255.192')).toBe(prefixToMask(26));
    expect(parseMask('/27')).toBe(prefixToMask(27));
    expect(parseMask('20')).toBe(prefixToMask(20));
    expect(parseMask('255.0.255.0')).toBeNull();
    expect(maskToPrefix(parseMask('255.255.248.0')!)).toBe(21);
  });

  it('adres sieci i rozgłoszeniowy', () => {
    expect(cidr(parseIp('172.16.45.130')!, prefixToMask(26))).toBe('172.16.45.128/26');
    const pr = hostAddressProblem(parseIp('192.168.1.255')!, prefixToMask(24));
    expect(pr).toMatch(/rozgłosz/i);
    expect(hostAddressProblem(parseIp('192.168.1.0')!, prefixToMask(24))).toMatch(/sieci/i);
    expect(hostAddressProblem(parseIp('192.168.1.63')!, prefixToMask(25))).toBeNull();
  });

  it('klasa adresu i lista VLAN-ów', () => {
    expect(ipClass(parseIp('10.1.2.3')!)).toContain('A');
    expect(ipClass(parseIp('191.1.2.3')!)).toContain('B');
    expect([...parseVlanList('10,20,30-32')!]).toEqual([10, 20, 30, 31, 32]);
  });
});
