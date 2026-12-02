"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";

const ASSIGNABLE_ROLES = [
  "ADMIN",
  "EDITOR",
  "INSTITUTIONAL_EDITOR",
  "ADVERTISER",
  "OPERATOR",
  "VIEWER",
] as const;

const SUPER_ROLES = ["SUPER_ADMIN", ...ASSIGNABLE_ROLES] as const;

const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: "Super Admin (Plataforma)",
  ADMIN: "Admin (Workspace completo)",
  EDITOR: "Editor (Conteúdos & Playlists)",
  INSTITUTIONAL_EDITOR: "Editor Institucional (Faculdade/Unidade)",
  ADVERTISER: "Anunciante (Comercial + Relatório PoP)",
  OPERATOR: "Operador (Ecrãs & Aprovações)",
  VIEWER: "Visualizador (Apenas leitura)",
};

type Member = {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  allowedGroupIds?: string[];
  createdAt: string;
};

type DeviceGroupRef = {
  id: string;
  name: string;
};

export function MembersManager({
  members,
  deviceGroups = [],
  currentUserId,
  operatorRole,
}: {
  members: Member[];
  deviceGroups?: DeviceGroupRef[];
  currentUserId: string;
  operatorRole: string;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<(typeof SUPER_ROLES)[number]>("EDITOR");
  const [newAllowedGroups, setNewAllowedGroups] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const roles =
    operatorRole === "SUPER_ADMIN" ? SUPER_ROLES : ASSIGNABLE_ROLES;

  function toggleNewGroup(groupId: string) {
    setNewAllowedGroups((prev) =>
      prev.includes(groupId)
        ? prev.filter((id) => id !== groupId)
        : [...prev, groupId],
    );
  }

  async function createMember(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        name,
        password,
        role,
        allowedGroupIds: newAllowedGroups,
      }),
    });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setError(data.error ?? "Erro");
      return;
    }
    setEmail("");
    setName("");
    setPassword("");
    setNewAllowedGroups([]);
    router.refresh();
  }

  async function patch(body: Record<string, unknown>, id: string) {
    setBusyId(id);
    setError(null);
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setBusyId(null);
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setError(data.error ?? "Erro");
      return;
    }
    router.refresh();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Novo membro</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-3 text-xs text-[var(--color-muted-foreground)]">
            Convites por email ainda não estão disponíveis. Cria a conta com
            password nesta fase.
          </p>
          <form onSubmit={createMember} className="space-y-3">
            <div className="space-y-2">
              <Label>Nome</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label>Email</Label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label>Password</Label>
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={8}
                required
              />
            </div>
            <div className="space-y-2">
              <Label>Role</Label>
              <select
                className="block h-9 w-full min-w-0 rounded-md border border-[var(--color-border)] bg-white px-2 text-sm"
                value={role}
                onChange={(e) =>
                  setRole(e.target.value as (typeof SUPER_ROLES)[number])
                }
              >
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r] ?? r}
                  </option>
                ))}
              </select>
            </div>
            {deviceGroups.length > 0 ? (
              <div className="space-y-2">
                <Label>Grupos de ecrãs permitidos (opcional)</Label>
                <p className="text-[11px] text-[var(--color-muted-foreground)]">
                  Deixe tudo desmarcado para permitir todos os grupos.
                </p>
                <div className="flex flex-wrap gap-2">
                  {deviceGroups.map((g) => {
                    const checked = newAllowedGroups.includes(g.id);
                    return (
                      <label
                        key={g.id}
                        className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--color-border)] px-2.5 py-1 text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleNewGroup(g.id)}
                        />
                        {g.name}
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : null}
            <Button type="submit">Criar membro</Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Membros do workspace</CardTitle>
        </CardHeader>
        <CardContent className="divide-y divide-[var(--color-border)]">
          {error ? (
            <p className="pb-3 text-sm text-[var(--color-destructive)]">{error}</p>
          ) : null}
          {members.map((u) => {
            const isSelf = u.id === currentUserId;
            const pending = busyId === u.id;
            return (
              <div key={u.id} className="space-y-2 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium">
                      {u.name}
                      {isSelf ? (
                        <span className="ml-2 text-[10px] uppercase text-[var(--color-primary)]">
                          tu
                        </span>
                      ) : null}
                    </p>
                    <p className="text-xs text-[var(--color-muted-foreground)]">
                      {u.email}
                    </p>
                  </div>
                  <Badge variant="muted">{u.status}</Badge>
                </div>
                {!isSelf ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      className="h-8 rounded-md border border-[var(--color-border)] bg-white px-2 text-xs"
                      value={u.role}
                      disabled={pending}
                      onChange={(e) =>
                        patch(
                          { action: "role", id: u.id, role: e.target.value },
                          u.id,
                        )
                      }
                    >
                      {roles.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABELS[r] ?? r}
                        </option>
                      ))}
                      {u.role === "SUPER_ADMIN" &&
                      operatorRole !== "SUPER_ADMIN" ? (
                        <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                      ) : null}
                    </select>
                    {u.status === "ACTIVE" ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={pending}
                        onClick={() =>
                          patch({ action: "suspend", id: u.id }, u.id)
                        }
                      >
                        Suspender
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={pending}
                        onClick={() =>
                          patch({ action: "activate", id: u.id }, u.id)
                        }
                      >
                        Activar
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={pending}
                      onClick={() =>
                        patch({ action: "remove", id: u.id }, u.id)
                      }
                    >
                      Remover
                    </Button>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--color-muted-foreground)]">
                    {ROLE_LABELS[u.role] ?? u.role} — use outro ADMIN para alterar a tua membership
                  </p>
                )}
                {deviceGroups.length > 0 && !isSelf ? (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[11px] text-[var(--color-muted-foreground)]">
                      Grupos:
                    </span>
                    {deviceGroups.map((g) => {
                      const currentGroups = u.allowedGroupIds ?? [];
                      const active = currentGroups.includes(g.id);
                      return (
                        <button
                          key={g.id}
                          type="button"
                          disabled={pending}
                          onClick={() => {
                            const next = active
                              ? currentGroups.filter((id) => id !== g.id)
                              : [...currentGroups, g.id];
                            void patch(
                              {
                                action: "groups",
                                id: u.id,
                                allowedGroupIds: next,
                              },
                              u.id,
                            );
                          }}
                          className={`rounded-full border px-2 py-0.5 text-[11px] transition-colors ${
                            active
                              ? "border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--color-primary)] font-medium"
                              : "border-[var(--color-border)] text-[var(--color-muted-foreground)] hover:bg-[var(--color-surface-muted)]"
                          }`}
                        >
                          {g.name}
                        </button>
                      );
                    })}
                    {(u.allowedGroupIds?.length ?? 0) === 0 ? (
                      <span className="text-[11px] text-[var(--color-muted-foreground)]">
                        (Todos)
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
