// Test dymny: każdy moduł Etapu 3 renderuje się bez błędów
import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { CablingTrainer } from '../modules/CablingTrainer';
import { AddressingTrainer } from '../modules/AddressingTrainer';
import { WinServerTrainer } from '../modules/WinServerTrainer';
import { LinuxTrainer } from '../modules/LinuxTrainer';
import { ScriptsTrainer } from '../modules/ScriptsTrainer';
import { HardwareTrainer } from '../modules/HardwareTrainer';
import { AssemblyTrainer } from '../modules/AssemblyTrainer';
import { CostTrainer } from '../modules/CostTrainer';

describe('moduły — render', () => {
  const cases: Array<[string, () => React.JSX.Element, RegExp]> = [
    ['okablowanie', () => <CablingTrainer />, /T568/],
    ['adresacja', () => <AddressingTrainer />, /Rodzaj zadań/],
    ['Windows Server', () => <WinServerTrainer />, /Menedżer serwera/],
    ['Linux', () => <LinuxTrainer />, /Tabela poleceń/],
    ['skrypty', () => <ScriptsTrainer />, /Uruchom/],
    ['podzespoły', () => <HardwareTrainer />, /Informacje o systemie/],
    ['montaż', () => <AssemblyTrainer />, /Gniazdo procesora/],
    ['kosztorys', () => <CostTrainer />, /Wartość netto/],
  ];
  for (const [name, el, re] of cases)
    it(name, () => {
      expect(renderToString(el())).toMatch(re);
    });
});
