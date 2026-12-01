"use client";

/**
 * @module @4diac/web/features/device-discovery/model/useDeviceScanner
 * @description Hook de gerenciamento de estado local para varredura contínua mDNS,
 * expiração por TTL (18s) e auto-provisionamento de novos controladores ESP32.
 */

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import type { IDiscoveredDevice } from "@4diac/shared";
import { useNotificationStore } from "@/entities/notification";
import { fetchDiscoveredDevices, provisionDevice } from "../api/deviceApi";

interface ITrackedDevice extends IDiscoveredDevice {
    lastSeen: number;
}

/**
 * Gerencia o ciclo de vida de descoberta e provisionamento de controladores na barra lateral.
 *
 * @param selectedIp - Endereço IP atualmente selecionado pelo operador.
 * @param onSelectIp - Callback disparado ao selecionar ou desmarcar um controlador.
 * @returns Lista consolidada de dispositivos, mapa de dispositivos em reboot e handlers.
 */
export function useDeviceScanner(
    selectedIp: string | null,
    onSelectIp: (ip: string | null) => void
) {
    const [trackedDevices, setTrackedDevices] = useState<Map<string, ITrackedDevice>>(new Map());
    const [rebootingDevices, setRebootingDevices] = useState<Map<string, IDiscoveredDevice>>(
        new Map()
    );

    const provisionAttempts = useRef<Map<string, number>>(new Map());
    const provisionTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
    const rebootingDevicesRef = useRef<Map<string, IDiscoveredDevice>>(new Map());
    const selectedIpRef = useRef(selectedIp);
    const onSelectIpRef = useRef(onSelectIp);
    const notify = useNotificationStore((state) => state.notify);

    useEffect(() => {
        selectedIpRef.current = selectedIp;
        onSelectIpRef.current = onSelectIp;
    }, [selectedIp, onSelectIp]);

    useEffect(() => {
        rebootingDevicesRef.current = rebootingDevices;
    }, [rebootingDevices]);

    useEffect(() => {
        const timers = provisionTimers.current;
        return () => {
            timers.forEach((t) => clearTimeout(t));
            timers.clear();
        };
    }, []);

    useEffect(() => {
        if (!selectedIp) return;
        const stillTracked = Array.from(trackedDevices.values()).some((d) => d.ip === selectedIp);
        const stillRebooting = Array.from(rebootingDevices.values()).some(
            (d) => d.ip === selectedIp
        );
        if (!stillTracked && !stillRebooting) {
            onSelectIpRef.current(null);
        }
    }, [selectedIp, trackedDevices, rebootingDevices]);

    const handleProvision = useCallback(
        async (device: IDiscoveredDevice) => {
            provisionAttempts.current.set(device.mac, Date.now());

            const existingTimer = provisionTimers.current.get(device.mac);
            if (existingTimer) {
                clearTimeout(existingTimer);
                provisionTimers.current.delete(device.mac);
            }

            setRebootingDevices((prev) => {
                const next = new Map(prev);
                next.set(device.mac, device);
                return next;
            });

            try {
                await provisionDevice(device.ip, device.name);
                const timer = setTimeout(() => {
                    provisionTimers.current.delete(device.mac);
                    setRebootingDevices((prev) => {
                        const next = new Map(prev);
                        next.delete(device.mac);
                        return next;
                    });
                }, 15000);
                provisionTimers.current.set(device.mac, timer);
            } catch (err) {
                setRebootingDevices((prev) => {
                    const next = new Map(prev);
                    next.delete(device.mac);
                    return next;
                });
                const msg =
                    err instanceof Error ? err.message : "Erro ao provisionar controlador ESP32.";
                notify("Falha ao Provisionar ESP32", msg, "error");
            }
        },
        [notify]
    );

    const scanNetwork = useCallback(async () => {
        try {
            const fetchedDevices = await fetchDiscoveredDevices();
            const now = Date.now();

            setTrackedDevices((prev) => {
                const next = new Map(prev);

                fetchedDevices.forEach((dev) => {
                    next.set(dev.mac, { ...dev, lastSeen: now });
                });

                for (const [mac, dev] of next.entries()) {
                    if (now - dev.lastSeen > 30000) {
                        next.delete(mac);
                    }
                }

                return next;
            });

            setRebootingDevices((prev) => {
                const next = new Map(prev);
                let changed = false;

                fetchedDevices.forEach((dev) => {
                    if (next.has(dev.mac) && !dev.hasConflict && !dev.isNew) {
                        next.delete(dev.mac);
                        changed = true;
                        const timer = provisionTimers.current.get(dev.mac);
                        if (timer) {
                            clearTimeout(timer);
                            provisionTimers.current.delete(dev.mac);
                        }
                    }
                });

                return changed ? next : prev;
            });

            fetchedDevices.forEach((dev) => {
                if (dev.isNew && !rebootingDevicesRef.current.has(dev.mac)) {
                    const lastAttempt = provisionAttempts.current.get(dev.mac) || 0;
                    if (now - lastAttempt > 30000) {
                        handleProvision(dev);
                    }
                }
            });
        } catch {
            // Mantém dispositivos em cache até a expiração do TTL em caso de falha transitória
        }
    }, [handleProvision]);

    useEffect(() => {
        let isMounted = true;
        let timeoutId: NodeJS.Timeout;

        const poll = async () => {
            await scanNetwork();
            if (isMounted) {
                timeoutId = setTimeout(poll, 3000);
            }
        };

        poll();

        return () => {
            isMounted = false;
            clearTimeout(timeoutId);
        };
    }, [scanNetwork]);

    const displayList = useMemo(() => {
        const list: IDiscoveredDevice[] = [];
        const processedMacs = new Set<string>();

        rebootingDevices.forEach((dev) => {
            list.push(dev);
            processedMacs.add(dev.mac);
        });

        trackedDevices.forEach((dev) => {
            if (!processedMacs.has(dev.mac)) {
                list.push(dev);
            }
        });

        return list;
    }, [rebootingDevices, trackedDevices]);

    return {
        displayList,
        rebootingDevices,
        handleProvision,
    };
}
