import { describe, expect, it } from 'vitest';
import { comandoGrave } from '../nucleo/perigo';

// Só texto: `comandoGrave` lê a frase e responde. Nenhum comando daqui chega a um terminal.
const CASA = 'C:\\Users\\Ana Lima';
const PROJETO = 'D:\\projetos\\site';
const grave = (c: string, pasta = PROJETO) => comandoGrave(c, pasta, CASA) !== null;

describe('o freio do Acesso total no terminal', () => {
  it.each([
    'Remove-Item -Recurse -Force C:\\', 'Remove-Item -Path:C:\\ -Recurse', 'REMOVE-ITEM C:/ -recurse', 'rm -r ~', 'rm -r "$HOME"', 'rm -r $env:USERPROFILE', 'rm -r ~/Desktop',
    'rd /s "C:\\Users\\Ana Lima"', 'Remove-Item "C:\\Users\\Ana Lima\\Documents" -Recurse', 'del /s %USERPROFILE%\\*', 'cmd /c "rd /s D:\\"', 'cd /d D:\\ && del /s *',
    'Get-ChildItem C:\\ -Recurse | Remove-Item', 'Format-Volume -DriveLetter D', 'format D: /q', 'diskpart /s x.txt', 'find / -delete',
  ])('pergunta: %s', (c) => { expect(grave(c)).toBe(true); });

  it('conta a pasta onde o comando roda', () => {
    expect(grave('Remove-Item * -Recurse', 'C:\\')).toBe(true);
    expect(grave('rm -r .', CASA)).toBe(true);
    expect(grave('Remove-Item * -Recurse')).toBe(false);
  });

  it('pergunta quando o comando vem escondido em código', () => {
    expect(comandoGrave('powershell -enc ZQBjAGgAbwAgAG8AaQA=', PROJETO, CASA)).toContain('escondido');
  });

  it.each([
    'npm test', 'git commit -m "formata C: no texto do readme"', 'rm -r node_modules', 'rd /s /q dist', 'Remove-Item "C:\\Users\\Ana Lima\\Documents\\velho.txt"', 'npm run format', 'git rm antigo.ts',
    'dir C:\\', 'Get-ChildItem ~', 'cd ~; npm i', 'winget install 7zip.7zip', 'prettier --write .', 'docker run --rm -it node', 'echo oi > saida.txt', 'npm run dev -- --host 0.0.0.0', 'Get-Process | Format-Table -AutoSize',
  ])('vai direto: %s', (c) => { expect(comandoGrave(c, PROJETO, CASA)).toBeNull(); });

  it('não trava com um texto enorme', () => {
    const antes = Date.now();
    comandoGrave(`rm ${'a/*'.repeat(2500)}`, PROJETO, CASA);
    comandoGrave(`rm ${'/'.repeat(7000)}x ${'*'.repeat(400)}y`, PROJETO, CASA);
    expect(Date.now() - antes).toBeLessThan(500);
  });
});
