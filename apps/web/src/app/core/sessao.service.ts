import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Perfil, RespostaOperacao } from './api';

export interface Usuario {
  id: string;
  nome: string;
  perfil: Perfil;
  senhaTemporaria: boolean;
}

/**
 * Estado da sessão no navegador. O JWT fica em cookie HttpOnly (inacessível
 * aqui); a interface só conhece os dados devolvidos por /api/auth/me.
 * Esconder botões é conveniência: a API repete todas as verificações.
 */
@Injectable({ providedIn: 'root' })
export class SessaoService {
  private readonly http = inject(HttpClient);
  private readonly usuarioAtual = signal<Usuario | null>(null);

  readonly usuario = this.usuarioAtual.asReadonly();
  readonly autenticado = computed(() => this.usuarioAtual() !== null);

  /** Consulta a sessão atual. Também faz a API emitir o cookie XSRF antes do login. */
  async carregar(): Promise<Usuario | null> {
    try {
      const { usuario } = await firstValueFrom(this.http.get<{ usuario: Usuario }>('/api/auth/me'));
      this.usuarioAtual.set(usuario);
    } catch {
      this.usuarioAtual.set(null);
    }
    return this.usuarioAtual();
  }

  async entrar(email: string, senha: string): Promise<Usuario> {
    const { usuario } = await firstValueFrom(
      this.http.post<{ usuario: Usuario }>('/api/auth/login', { email, senha }),
    );
    this.usuarioAtual.set(usuario);
    return usuario;
  }

  async trocarSenha(novaSenha: string, confirmacao: string): Promise<RespostaOperacao> {
    const resposta = await firstValueFrom(
      this.http.post<RespostaOperacao>('/api/auth/trocar-senha', { novaSenha, confirmacao }),
    );
    const usuario = this.usuarioAtual();
    if (usuario) this.usuarioAtual.set({ ...usuario, senhaTemporaria: false });
    return resposta;
  }

  async sair(): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/api/auth/logout', {}));
    } finally {
      this.encerrarLocalmente();
    }
  }

  /** Usado quando a API informa sessão expirada ou revogada. */
  encerrarLocalmente(): void {
    this.usuarioAtual.set(null);
  }

  temPerfil(...perfis: Perfil[]): boolean {
    const usuario = this.usuarioAtual();
    return usuario !== null && perfis.includes(usuario.perfil);
  }
}
