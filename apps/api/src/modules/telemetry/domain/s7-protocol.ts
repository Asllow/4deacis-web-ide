/**
 * @module @4diac/api/modules/telemetry/domain/s7-protocol
 * @description Funções puras de parsing de tags e codificação/validação de pacotes
 * Siemens S7comm sobre ISO-on-TCP (RFC 1006 / TPKT + COTP + S7 Write Var).
 */

import type { IS7CommandTarget } from "@4diac/shared";

/**
 * Representação estruturada e normalizada de um endereço de tag Siemens S7.
 */
export interface IS7ParsedTag {
    area: number;
    areaName: "I" | "Q" | "M" | "DB";
    dbNumber: number;
    size: "X" | "B" | "W" | "D";
    byteOffset: number;
    bitOffset: number;
    normalizedTag: string;
}

const S7_AREA_CODES = {
    I: 0x81,
    Q: 0x82,
    M: 0x83,
    DB: 0x84,
} as const;

const MAX_S7_BYTE_OFFSET = 2_097_151;

/**
 * Interpreta e normaliza uma tag Siemens S7 (case-insensitive).
 *
 * Exemplos suportados: `IX0.0`, `QX0.2`, `Q0.2`, `IB0`, `IW276`, `QW272`,
 * `MW20`, `MD40`, `DB1.DBX4.1`, `DB1.DBW6`, `DB1.DBD0`.
 *
 * @param rawTag - Endereço textual da tag S7.
 * @returns Metadados da área de memória e deslocamento em bytes/bits.
 * @throws {Error} Se a sintaxe da tag for inválida ou o deslocamento exceder o limite S7.
 */
export function parseS7Tag(rawTag: string): IS7ParsedTag {
    const normalized = String(rawTag || "").trim().toUpperCase();

    const dbBitMatch = normalized.match(/^DB(\d+)\.(?:DB)?X(\d+)\.([0-7])$/);
    if (dbBitMatch) {
        const dbNumber = Number(dbBitMatch[1]);
        const byteOffset = Number(dbBitMatch[2]);
        const bitOffset = Number(dbBitMatch[3]);
        if (dbNumber < 1 || dbNumber > 65535 || byteOffset > MAX_S7_BYTE_OFFSET) {
            throw new Error(`Tag S7 fora dos limites válidos: "${rawTag}".`);
        }
        return {
            area: S7_AREA_CODES.DB,
            areaName: "DB",
            dbNumber,
            size: "X",
            byteOffset,
            bitOffset,
            normalizedTag: `DB${dbNumber}.DBX${byteOffset}.${bitOffset}`,
        };
    }

    const dbScalarMatch = normalized.match(/^DB(\d+)\.(?:DB)?([BWD])(\d+)$/);
    if (dbScalarMatch) {
        const dbNumber = Number(dbScalarMatch[1]);
        const size = dbScalarMatch[2] as "B" | "W" | "D";
        const byteOffset = Number(dbScalarMatch[3]);
        if (dbNumber < 1 || dbNumber > 65535 || byteOffset > MAX_S7_BYTE_OFFSET) {
            throw new Error(`Tag S7 fora dos limites válidos: "${rawTag}".`);
        }
        return {
            area: S7_AREA_CODES.DB,
            areaName: "DB",
            dbNumber,
            size,
            byteOffset,
            bitOffset: 0,
            normalizedTag: `DB${dbNumber}.DB${size}${byteOffset}`,
        };
    }

    const ioBitMatch = normalized.match(/^([IQM])X?(\d+)\.([0-7])$/);
    if (ioBitMatch) {
        const areaName = ioBitMatch[1] as "I" | "Q" | "M";
        const byteOffset = Number(ioBitMatch[2]);
        const bitOffset = Number(ioBitMatch[3]);
        if (byteOffset > MAX_S7_BYTE_OFFSET) {
            throw new Error(`Tag S7 fora dos limites válidos: "${rawTag}".`);
        }
        return {
            area: S7_AREA_CODES[areaName],
            areaName,
            dbNumber: 0,
            size: "X",
            byteOffset,
            bitOffset,
            normalizedTag: `${areaName}X${byteOffset}.${bitOffset}`,
        };
    }

    const ioScalarMatch = normalized.match(/^([IQM])([BWD])(\d+)$/);
    if (ioScalarMatch) {
        const areaName = ioScalarMatch[1] as "I" | "Q" | "M";
        const size = ioScalarMatch[2] as "B" | "W" | "D";
        const byteOffset = Number(ioScalarMatch[3]);
        if (byteOffset > MAX_S7_BYTE_OFFSET) {
            throw new Error(`Tag S7 fora dos limites válidos: "${rawTag}".`);
        }
        return {
            area: S7_AREA_CODES[areaName],
            areaName,
            dbNumber: 0,
            size,
            byteOffset,
            bitOffset: 0,
            normalizedTag: `${areaName}${size}${byteOffset}`,
        };
    }

    throw new Error(
        `Tag S7 inválida: "${rawTag}". Use formatos como IX0.0, QX0.2, IB0, IW276, QW272, MD40, DB1.DBX4.1 ou DB1.DBW6.`
    );
}

/**
 * Codifica um valor numérico para escrita S7 de acordo com a largura da tag e o tipo configurado.
 */
export function encodeS7WriteValue(
    parsedTag: IS7ParsedTag,
    value: number,
    dataType: IS7CommandTarget["dataType"] = "auto"
): { payload: Buffer; isBit: boolean; resolvedType: string } {
    if (dataType === "bit" && parsedTag.size !== "X") {
        throw new Error(
            `Escrita de bit exige uma tag de bit (ex.: QX0.2 ou DB1.DBX4.1); recebido "${parsedTag.normalizedTag}".`
        );
    }

    if (parsedTag.size === "X") {
        return {
            payload: Buffer.from([value !== 0 ? 1 : 0]),
            isBit: true,
            resolvedType: "bit",
        };
    }

    if (parsedTag.size === "B") {
        const clamped = Math.min(255, Math.max(0, Math.round(value)));
        return {
            payload: Buffer.from([clamped]),
            isBit: false,
            resolvedType: "byte",
        };
    }

    if (parsedTag.size === "W") {
        const buf = Buffer.alloc(2);
        if (dataType === "uint16" || (dataType === "auto" && value > 32767)) {
            const clamped = Math.min(65535, Math.max(0, Math.round(value)));
            buf.writeUInt16BE(clamped, 0);
            return { payload: buf, isBit: false, resolvedType: "uint16" };
        }
        const clamped = Math.min(32767, Math.max(-32768, Math.round(value)));
        buf.writeInt16BE(clamped, 0);
        return { payload: buf, isBit: false, resolvedType: "int16" };
    }

    const buf = Buffer.alloc(4);
    if (dataType === "dint") {
        const clamped = Math.min(2_147_483_647, Math.max(-2_147_483_648, Math.round(value)));
        buf.writeInt32BE(clamped, 0);
        return { payload: buf, isBit: false, resolvedType: "dint" };
    }

    buf.writeFloatBE(value, 0);
    return { payload: buf, isBit: false, resolvedType: "real" };
}

/**
 * Monta o quadro TPKT + COTP Connection Request (CR) para o rack e slot do CLP Siemens S7.
 */
export function buildS7CotpConnectRequest(rack: number, slot: number): Buffer {
    const rackSlotByte = ((rack & 0x07) << 5) | (slot & 0x1f);
    return Buffer.from([
        0x03,
        0x00,
        0x00,
        0x16,
        0x11,
        0xe0,
        0x00,
        0x00,
        0x00,
        0x01,
        0x00,
        0xc0,
        0x01,
        0x0a,
        0xc1,
        0x02,
        0x01,
        0x00,
        0xc2,
        0x02,
        0x01,
        rackSlotByte,
    ]);
}

/**
 * Valida o quadro de confirmação COTP Connection Confirm (CC).
 */
export function validateS7CotpConnectConfirm(frame: Buffer): void {
    if (frame.length < 11 || frame[0] !== 0x03 || (frame[5] & 0xf0) !== 0xd0) {
        throw new Error("Falha no handshake ISO-on-TCP (COTP CC recusado pelo CLP S7).");
    }
}

/**
 * Monta o pacote S7 Setup Communication para negociação inicial da sessão.
 */
export function buildS7SetupCommRequest(): Buffer {
    return Buffer.from([
        0x03,
        0x00,
        0x00,
        0x19,
        0x02,
        0xf0,
        0x80,
        0x32,
        0x01,
        0x00,
        0x00,
        0x00,
        0x01,
        0x00,
        0x08,
        0x00,
        0x00,
        0xf0,
        0x00,
        0x00,
        0x01,
        0x00,
        0x01,
        0x01,
        0xe0,
    ]);
}

/**
 * Valida a resposta S7 Setup Communication.
 */
export function validateS7SetupCommResponse(frame: Buffer): void {
    if (frame.length < 19 || frame[7] !== 0x32 || frame[8] !== 0x03) {
        throw new Error("Resposta S7 Setup Communication inválida.");
    }
    if (frame[17] !== 0 || frame[18] !== 0) {
        throw new Error(
            `Erro na negociação S7 (classe 0x${frame[17].toString(16)}, código 0x${frame[18].toString(16)}).`
        );
    }
}

/**
 * Monta o pacote completo TPKT + COTP DT + S7 Write Var (`0x05`) para a tag informada.
 */
export function buildS7WriteVarRequest(
    parsedTag: IS7ParsedTag,
    value: number,
    dataType: IS7CommandTarget["dataType"] = "auto"
): { frame: Buffer; resolvedType: string } {
    const { payload, isBit, resolvedType } = encodeS7WriteValue(parsedTag, value, dataType);

    const param = Buffer.alloc(14);
    param[0] = 0x05;
    param[1] = 0x01;
    param[2] = 0x12;
    param[3] = 0x0a;
    param[4] = 0x10;
    param[5] = isBit ? 0x01 : 0x02;
    param.writeUInt16BE(isBit ? 1 : payload.length, 6);
    param.writeUInt16BE(parsedTag.dbNumber, 8);
    param[10] = parsedTag.area;

    const bitAddress = parsedTag.byteOffset * 8 + parsedTag.bitOffset;
    param[11] = (bitAddress >> 16) & 0xff;
    param[12] = (bitAddress >> 8) & 0xff;
    param[13] = bitAddress & 0xff;

    const data = Buffer.alloc(4 + payload.length);
    data[0] = 0x00;
    data[1] = isBit ? 0x03 : 0x04;
    data.writeUInt16BE(isBit ? 1 : payload.length * 8, 2);
    payload.copy(data, 4);

    const totalLen = 4 + 3 + 10 + param.length + data.length;
    const header = Buffer.alloc(17);
    header[0] = 0x03;
    header[1] = 0x00;
    header.writeUInt16BE(totalLen, 2);
    header[4] = 0x02;
    header[5] = 0xf0;
    header[6] = 0x80;
    header[7] = 0x32;
    header[8] = 0x01;
    header.writeUInt16BE(0, 9);
    header.writeUInt16BE(2, 11);
    header.writeUInt16BE(param.length, 13);
    header.writeUInt16BE(data.length, 15);

    return {
        frame: Buffer.concat([header, param, data]),
        resolvedType,
    };
}

const S7_RETURN_CODE_MESSAGES: Record<number, string> = {
    0x01: "falha de hardware no CLP",
    0x03: "acesso negado ao objeto",
    0x05: "endereço da tag fora dos limites no CLP",
    0x06: "tipo de dado não suportado pelo CLP",
    0x07: "tamanho de dado incompatível",
    0x0a: "objeto ou Data Block (DB) inexistente no CLP",
};

/**
 * Valida a resposta S7 Write Var (`0x05`) garantindo sucesso (`0xff`).
 */
export function validateS7WriteVarResponse(frame: Buffer): void {
    if (frame.length < 19 || frame[7] !== 0x32 || frame[8] !== 0x03) {
        throw new Error("Resposta S7 Write Var inválida.");
    }

    const errorClass = frame[17];
    const errorCode = frame[18];
    if (errorClass !== 0 || errorCode !== 0) {
        throw new Error(
            `Erro S7 no cabeçalho (classe 0x${errorClass.toString(16)}, código 0x${errorCode.toString(16)}).`
        );
    }

    const paramLen = frame.readUInt16BE(13);
    const dataLen = frame.readUInt16BE(15);
    const dataOffset = 19 + paramLen;

    if (dataLen < 1 || frame.length < dataOffset + 1) {
        throw new Error("Resposta S7 Write Var incompleta.");
    }

    const itemReturnCode = frame[dataOffset];
    if (itemReturnCode !== 0xff) {
        const detail =
            S7_RETURN_CODE_MESSAGES[itemReturnCode] ||
            `código de retorno 0x${itemReturnCode.toString(16)}`;
        throw new Error(`CLP Siemens S7 recusou a escrita (${detail}).`);
    }
}
