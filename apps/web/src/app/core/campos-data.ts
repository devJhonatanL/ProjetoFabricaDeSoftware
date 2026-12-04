import { AfterViewInit, Directive, ElementRef, OnDestroy, forwardRef, inject } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

/**
 * Campos de data e hora sempre no padrão brasileiro (dd/mm/aaaa e 24 horas),
 * qualquer que seja o idioma do navegador. O `<input type="date">` segue o
 * idioma do navegador (mm/dd/yyyy e AM/PM em inglês); estes campos são texto
 * com máscara. O formulário continua trabalhando com o formato da API:
 * AAAA-MM-DD para datas e HH:MM para horários.
 */
abstract class CampoComMascara implements ControlValueAccessor {
  protected readonly elemento = inject(ElementRef<HTMLInputElement>).nativeElement as HTMLInputElement;
  protected aoMudar: (valor: string) => void = () => undefined;
  protected aoTocar: () => void = () => undefined;

  /** Valor do formulário → texto exibido. */
  protected abstract paraTexto(valor: string): string;
  /** Texto digitado (já com máscara) → valor do formulário. */
  protected abstract paraValor(texto: string): string;
  protected abstract mascarar(digitos: string): string;

  writeValue(valor: string | null): void {
    this.elemento.value = valor ? this.paraTexto(valor) : '';
  }
  registerOnChange(fn: (valor: string) => void): void {
    this.aoMudar = fn;
  }
  registerOnTouched(fn: () => void): void {
    this.aoTocar = fn;
  }
  setDisabledState(desabilitado: boolean): void {
    this.elemento.disabled = desabilitado;
    this.aoDesabilitar(desabilitado);
  }
  protected aoDesabilitar(_desabilitado: boolean): void {
    /* sobrescrito pelo campo de data */
  }

  protected digitar(texto: string): void {
    const mascarado = this.mascarar(texto.replace(/\D/g, ''));
    this.elemento.value = mascarado;
    this.aoMudar(this.paraValor(mascarado));
  }
}

@Directive({
  selector: 'input[appData]',
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => CampoData), multi: true }],
  host: {
    type: 'text',
    inputmode: 'numeric',
    maxlength: '10',
    autocomplete: 'off',
    placeholder: 'dd/mm/aaaa',
    '(input)': 'digitar($any($event.target).value)',
    '(blur)': 'aoTocar()',
  },
})
export class CampoData extends CampoComMascara implements AfterViewInit, OnDestroy {
  /**
   * Calendário (pedido do responsável, 30/11/2026): um botão ao lado do campo abre
   * o seletor de datas do navegador. O campo continua exibindo dd/mm/aaaa; o
   * seletor só serve para escolher a data. Os elementos ficam logo depois do
   * campo e são removidos junto com ele.
   */
  private seletor?: HTMLSpanElement;
  private nativo?: HTMLInputElement;
  private botao?: HTMLButtonElement;

  ngAfterViewInit(): void {
    const doc = this.elemento.ownerDocument;
    this.seletor = doc.createElement('span');
    this.seletor.className = 'seletor-data';
    this.botao = doc.createElement('button');
    this.botao.type = 'button';
    this.botao.className = 'botao-calendario';
    this.botao.setAttribute('aria-label', 'Escolher a data no calendário');
    this.botao.title = 'Escolher no calendário';
    this.botao.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h14v15H5zM5 10h14M9 3v4M15 3v4"/></svg>';
    this.nativo = doc.createElement('input');
    this.nativo.type = 'date';
    this.nativo.className = 'data-nativa';
    this.nativo.tabIndex = -1;
    this.nativo.setAttribute('aria-hidden', 'true');
    this.botao.addEventListener('click', () => this.abrirCalendario());
    this.nativo.addEventListener('change', () => this.escolher(this.nativo!.value));
    this.seletor.append(this.botao, this.nativo);
    this.elemento.after(this.seletor);
    this.botao.disabled = this.elemento.disabled;
  }

  ngOnDestroy(): void {
    this.seletor?.remove();
  }

  protected override aoDesabilitar(desabilitado: boolean): void {
    if (this.botao) this.botao.disabled = desabilitado;
  }

  private abrirCalendario(): void {
    const nativo = this.nativo!;
    const atual = this.paraValor(this.elemento.value);
    nativo.value = /^\d{4}-\d{2}-\d{2}$/.test(atual) ? atual : '';
    try {
      nativo.showPicker();
    } catch {
      nativo.click(); // navegadores sem showPicker
    }
  }

  /** Data escolhida no calendário (AAAA-MM-DD) → campo em dd/mm/aaaa e valor do formulário. */
  private escolher(iso: string): void {
    if (!iso) return;
    this.elemento.value = this.paraTexto(iso);
    this.aoMudar(iso);
    this.aoTocar();
    this.elemento.focus();
  }

  protected paraTexto(valor: string): string {
    const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
    return partes ? `${partes[3]}/${partes[2]}/${partes[1]}` : valor;
  }
  /** Data completa vira AAAA-MM-DD; incompleta segue como digitada, e a API a recusa com a mensagem do campo. */
  protected paraValor(texto: string): string {
    const partes = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(texto);
    return partes ? `${partes[3]}-${partes[2]}-${partes[1]}` : texto;
  }
  protected mascarar(d: string): string {
    d = d.slice(0, 8);
    if (d.length > 4) return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
    if (d.length > 2) return `${d.slice(0, 2)}/${d.slice(2)}`;
    return d;
  }
}

@Directive({
  selector: 'input[appHora]',
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => CampoHora), multi: true }],
  host: {
    type: 'text',
    inputmode: 'numeric',
    maxlength: '5',
    autocomplete: 'off',
    placeholder: 'hh:mm',
    '(input)': 'digitar($any($event.target).value)',
    '(blur)': 'aoTocar()',
  },
})
export class CampoHora extends CampoComMascara {
  protected paraTexto(valor: string): string {
    return valor.slice(0, 5);
  }
  protected paraValor(texto: string): string {
    return texto;
  }
  protected mascarar(d: string): string {
    d = d.slice(0, 4);
    return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
  }
}
