export type StatementRow = {
  date: Date;
  amount: bigint;
  originalAmount: bigint | null;
  originalCurrency: number | null;
  description: string | null;
  mcc: number | null;
  category: string | null;
  commission: bigint | null;
  ownTransfer: boolean;
  raw: Record<string, string>;
};

export type Statement = { currency: number; part: string | null; rows: StatementRow[] };

export type FileInput = Uint8Array | ArrayBuffer | Blob;

export async function bytesOf(input: FileInput): Promise<Uint8Array> {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  return new Uint8Array(await input.arrayBuffer());
}
