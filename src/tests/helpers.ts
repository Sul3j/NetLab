// Wspólne helpery testów silnika
import { NetworkModel } from '../engine/network';
import { runCommand } from '../engine/cli';
import { emptyProject } from '../engine/factory';
import { dev, link } from '../tasks/tasks';
import type { Device, DeviceType, Project } from '../engine/types';

export { dev, link };

export const D = (p: Project, id: string): Device => p.devices.find((d) => d.id === id)!;
export const port = (p: Project, id: string, name: string) => D(p, id).ports.find((x) => x.name === name)!;
export const model = (p: Project) => new NetworkModel(p);

export function setIp(p: Project, id: string, ip: string, mask = '255.255.255.0', gateway = '', dns = '') {
  Object.assign(D(p, id).net!, { mode: 'static', ip, mask, gateway, dns });
}

export function project(autoMdix = true): Project {
  const p = emptyProject('test');
  p.settings.autoMdix = autoMdix;
  return p;
}

/** Host z domyślnymi ustawieniami fabrycznymi (zapora jak w Windows: ping zablokowany) */
export function rawHost(p: Project, type: DeviceType, id: string, name = id): Device {
  return dev(p, type, id, name, 0, 0, (d) => {
    if (d.firewall) d.firewall.icmpEcho = false;
  });
}

export const cli = (p: Project, id: string, cmd: string) => runCommand(new NetworkModel(p), id, cmd, true).lines.join('\n');
