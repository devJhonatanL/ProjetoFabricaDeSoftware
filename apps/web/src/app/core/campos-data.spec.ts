import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { CampoData, CampoHora } from './campos-data';

@Component({
  imports: [ReactiveFormsModule, CampoData, CampoHora],
  template: `<input id="data" appData [formControl]="data" /><input id="hora" appHora [formControl]="hora" />`,
})
class Tela {
  data = new FormControl('', { nonNullable: true });
  hora = new FormControl('', { nonNullable: true });
}

function digitar(campo: HTMLInputElement, texto: string): void {
  campo.value = texto;
  campo.dispatchEvent(new Event('input'));
}

describe('Campos de data e hora no padrão brasileiro', () => {
  async function montar() {
    const fixture = TestBed.createComponent(Tela);
    await fixture.whenStable();
    const tela = fixture.nativeElement as HTMLElement;
    return {
      componente: fixture.componentInstance,
      fixture,
      data: tela.querySelector<HTMLInputElement>('#data')!,
      hora: tela.querySelector<HTMLInputElement>('#hora')!,
    };
  }

  it('são campos de texto com exemplo dd/mm/aaaa e hh:mm, independentes do idioma do navegador', async () => {
    const { data, hora } = await montar();
    expect(data.type).toBe('text');
    expect(data.placeholder).toBe('dd/mm/aaaa');
    expect(hora.placeholder).toBe('hh:mm');
  });

  it('digitar só números aplica a máscara e o formulário recebe AAAA-MM-DD', async () => {
    const { componente, data } = await montar();
    digitar(data, '05122026');
    expect(data.value).toBe('05/12/2026');
    expect(componente.data.value).toBe('2026-12-05');
  });

  it('data incompleta segue como digitada (a API a recusa com a mensagem do campo)', async () => {
    const { componente, data } = await montar();
    digitar(data, '0512');
    expect(data.value).toBe('05/12');
    expect(componente.data.value).toBe('05/12');
    digitar(data, '');
    expect(componente.data.value).toBe('');
  });

  it('valor vindo do formulário (AAAA-MM-DD) é exibido como dd/mm/aaaa', async () => {
    const { componente, data, fixture } = await montar();
    componente.data.setValue('1990-05-20');
    await fixture.whenStable();
    expect(data.value).toBe('20/05/1990');
  });

  it('hora em 24 horas com máscara hh:mm', async () => {
    const { componente, hora } = await montar();
    digitar(hora, '1830');
    expect(hora.value).toBe('18:30');
    expect(componente.hora.value).toBe('18:30');
    digitar(hora, '18:305');
    expect(hora.value).toBe('18:30');
  });

  it('botão de calendário: a data escolhida aparece em dd/mm/aaaa e o formulário recebe AAAA-MM-DD', async () => {
    const { componente, data, fixture } = await montar();
    const botao = data.nextElementSibling!.querySelector<HTMLButtonElement>('.botao-calendario')!;
    const nativo = data.nextElementSibling!.querySelector<HTMLInputElement>('input[type=date]')!;
    expect(botao.getAttribute('aria-label')).toBe('Escolher a data no calendário');
    expect(nativo.tabIndex).toBe(-1); // o calendário não entra na navegação por Tab

    const abrir = vi.fn();
    nativo.showPicker = abrir;
    componente.data.setValue('2026-12-05');
    await fixture.whenStable();
    botao.click();
    expect(abrir).toHaveBeenCalled();
    expect(nativo.value).toBe('2026-12-05'); // abre na data já digitada

    nativo.value = '2026-12-24';
    nativo.dispatchEvent(new Event('change'));
    expect(data.value).toBe('24/12/2026');
    expect(componente.data.value).toBe('2026-12-24');
  });

  it('campo desabilitado também desabilita o calendário', async () => {
    const { componente, data, fixture } = await montar();
    componente.data.disable();
    await fixture.whenStable();
    expect(data.nextElementSibling!.querySelector<HTMLButtonElement>('.botao-calendario')!.disabled).toBe(true);
  });
});
