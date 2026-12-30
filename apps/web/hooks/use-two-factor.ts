"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export function useTwoFactorStatus() {
  return useQuery({
    queryKey: ["2fa", "status"],
    queryFn: () => api.get<{ enabled: boolean; recoveryCodesLeft: number }>("/auth/2fa/status"),
  });
}

export function useTwoFactorActions() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: ["2fa"] });
  return {
    // Setup and enable re-authenticate with the password: a stolen session
    // alone must not be able to bind the attacker's authenticator.
    setup: useMutation({
      mutationFn: (password: string) =>
        api.post<{ secret: string; otpauthUrl: string }>("/auth/2fa/setup", { password }),
    }),
    enable: useMutation({
      mutationFn: (v: { password: string; code: string }) =>
        api.post<{ recoveryCodes: string[] }>("/auth/2fa/enable", v),
      onSuccess: done,
    }),
    disable: useMutation({
      mutationFn: (v: { password: string; code: string }) => api.post("/auth/2fa/disable", v),
      onSuccess: done,
    }),
  };
}
