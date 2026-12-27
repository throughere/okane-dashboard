import { formatDate, formatRange } from "#lib/dates.ts";
import { deviceStamp, knownTime, localDay } from "#lib/time.ts";
import { data } from "./store.svelte.ts";

type When = string | number | Date;

export const showDay = (d: When) =>
  formatDate(typeof d === "string" && d.length === 10 ? d : localDay(new Date(d)), data.dateFormat);

export const showRange = (from: string, to: string) => formatRange(from, to, data.dateFormat);

export const showTime = (d: When) => `${showDay(d)} ${knownTime(new Date(d))}`.trimEnd();

export const showDeviceDay = (d: When) => formatDate(deviceStamp(new Date(d)), data.dateFormat);

export const showDeviceTime = (d: When) => `${showDeviceDay(d)} ${deviceStamp(new Date(d)).slice(11)}`;
