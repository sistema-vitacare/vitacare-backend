import type { EntityManager } from 'typeorm';

export type Row = Record<string, unknown>;

/** Abaixo do limite de 65.535 parametros por comando do PostgreSQL. */
const MAX_PARAMETERS = 30_000;

/**
 * Insere linhas ja montadas, em blocos. Todas as linhas de uma tabela tem as
 * mesmas colunas; os tipos vem das colunas de destino. `jsonb` chega como
 * texto JSON e `text[]` como array do JavaScript.
 */
export const insertRows = async (
  manager: EntityManager,
  table: string,
  rows: Row[],
): Promise<number> => {
  if (rows.length === 0) return 0;

  const columns = Object.keys(rows[0]);
  const size = Math.max(1, Math.floor(MAX_PARAMETERS / columns.length));

  for (let start = 0; start < rows.length; start += size) {
    const batch = rows.slice(start, start + size);
    const parameters: unknown[] = [];
    const tuples = batch.map((row) => {
      const keys = Object.keys(row);

      if (
        keys.length !== columns.length ||
        keys.some((key, index) => key !== columns[index])
      ) {
        throw new Error(
          `Linha de ${table} com colunas diferentes da primeira.`,
        );
      }

      return `(${columns
        .map((column) => {
          parameters.push(row[column]);

          return `$${parameters.length}`;
        })
        .join(', ')})`;
    });

    await manager.query(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES ${tuples.join(', ')}`,
      parameters,
    );
  }

  return rows.length;
};
