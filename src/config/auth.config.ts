import { registerAs } from '@nestjs/config';

/**
 * Prazos e limites de autenticacao decididos em 2026-09-21. Ficam aqui para
 * que use case, guard e limitador leiam o mesmo valor e para que um ajuste
 * futuro seja uma mudanca unica, registrada no vault.
 */
export default registerAs('auth', () => ({
  /**
   * Sessao normal: 12 horas sem atividade, igual ao prazo absoluto (decidido
   * por Mateus em 2026-12-12; ate entao, 30 minutos).
   */
  sessionIdleSeconds: 43200,
  /** Sessao normal: 12 horas absolutas. */
  sessionAbsoluteSeconds: 43200,
  /** Sessao restrita de primeiro acesso: 10 minutos. */
  firstAccessSeconds: 600,
  /** Token de recuperacao por link: 15 minutos. */
  recoverySeconds: 900,
  /** Senha temporaria da redefinicao administrativa: 24 horas. */
  temporaryPasswordSeconds: 86400,
  /** Janela e bloqueio de login: 5 falhas em 15 minutos, bloqueio de 15. */
  loginWindowSeconds: 900,
  loginBlockSeconds: 900,
  loginMaxFailures: 5,
  /** Recuperacao: 3 por conta e 10 por IP em uma hora. */
  recoveryWindowSeconds: 3600,
  recoveryMaxPerAccount: 3,
  recoveryMaxPerIp: 10,
  /** Convite por link (BE-31): `INVITATION_TTL_HOURS`, padrao 72 h. */
  invitationSeconds: Number(process.env.INVITATION_TTL_HOURS ?? 72) * 3600,
  /** Consulta e aceite do convite: 30 por IP em uma hora, somados. */
  invitationWindowSeconds: 3600,
  invitationMaxPerIp: 30,
}));
