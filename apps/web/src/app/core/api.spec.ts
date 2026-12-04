import { HttpErrorResponse } from '@angular/common/http';
import { lerErro } from './api';

describe('lerErro: mensagem certa para cada tipo de falha', () => {
  it('usa o envelope da API quando ele existe', () => {
    const erro = new HttpErrorResponse({ status: 409, error: { codigo: 'MSGE-40', mensagem: 'Conflito.' } });
    expect(lerErro(erro)).toEqual({ codigo: 'MSGE-40', mensagem: 'Conflito.' });
  });

  it('sem resposta do servidor (status 0): MSGE-38, falha de comunicação', () => {
    expect(lerErro(new HttpErrorResponse({ status: 0 })).codigo).toBe('MSGE-38');
  });

  it.each([502, 503, 504])('servidor ou banco indisponível (%i) sem envelope: MSGE-39', (status) => {
    expect(lerErro(new HttpErrorResponse({ status })).codigo).toBe('MSGE-39');
  });

  it('demais falhas sem envelope: MSGE-11, sem atribuir a causa à conexão do usuário', () => {
    const r = lerErro(new HttpErrorResponse({ status: 500 }));
    expect(r.codigo).toBe('MSGE-11');
    expect(r.mensagem).not.toMatch(/conexão/i);
  });
});
