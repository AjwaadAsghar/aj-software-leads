"use client";

import { useState } from "react";
import { Ban, CalendarClock, ChevronDown, Download, Gauge, ListPlus, Sparkles, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/overlays";
import { Input, Label, NativeSelect } from "@/components/ui/primitives";
import { api, downloadPost } from "@/lib/client-api";
import { LEAD_STATUSES } from "@/lib/constants";
import type { LeadList } from "@/lib/lead-types";
import { addDaysISO, cn, formatNumber } from "@/lib/utils";

export function BulkBar({
  ids,
  lists,
  onClear,
  onDone,
  onListsChanged,
  currentListId,
}: {
  ids: string[];
  lists: LeadList[];
  onClear: () => void;
  onDone: () => void;
  onListsChanged: () => void;
  currentListId?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [listId, setListId] = useState("");
  const [newList, setNewList] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const [followOpen, setFollowOpen] = useState(false);
  const [date, setDate] = useState(addDaysISO(1));
  const [confirmDelete, setConfirmDelete] = useState(false);

  const bulk = async (body: Record<string, unknown>, success: string) => {
    setBusy(true);
    try {
      await api("/api/leads/bulk", { body: { ...body, ids } });
      toast.success(success);
      onDone();
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const n = formatNumber(ids.length);

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-1.5 border-b bg-primary/10 px-3 py-1.5",
        "max-md:fixed max-md:inset-x-2 max-md:bottom-2 max-md:z-40 max-md:rounded-lg max-md:border max-md:bg-popover max-md:shadow-xl",
      )}
    >
      <span className="mr-1 text-xs font-medium">{n} selected</span>

      <Popover open={listOpen} onOpenChange={setListOpen}>
        <PopoverTrigger asChild>
          <Button size="xs" variant="outline" disabled={busy}>
            <ListPlus className="size-3" /> Add to list
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-72">
          <div className="grid gap-2">
            <Label>Existing list</Label>
            <NativeSelect value={listId} onChange={(e) => setListId(e.target.value)}>
              <option value="">Choose a list...</option>
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </NativeSelect>
            <Label>Or create a new list</Label>
            <Input value={newList} onChange={(e) => setNewList(e.target.value)} placeholder="Dubai IELTS batch 1" />
            <Button
              size="sm"
              disabled={busy || (!listId && !newList.trim())}
              onClick={async () => {
                const ok = await bulk(
                  listId ? { action: "add_to_list", listId } : { action: "add_to_list", newListName: newList.trim() },
                  `Added ${n} leads to ${listId ? lists.find((l) => l.id === listId)?.name : newList.trim()}`,
                );
                if (ok) {
                  setListOpen(false);
                  setNewList("");
                  setListId("");
                  onListsChanged();
                }
              }}
            >
              Add {n} leads
            </Button>
          </div>
        </PopoverContent>
      </Popover>

      {currentListId && (
        <Button size="xs" variant="outline" disabled={busy} onClick={() => bulk({ action: "remove_from_list", listId: currentListId }, "Removed from list")}>
          Remove from list
        </Button>
      )}

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="xs" variant="outline" disabled={busy}>
            Status <ChevronDown className="size-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {LEAD_STATUSES.map((s) => (
            <DropdownMenuItem key={s.value} onSelect={() => bulk({ action: "status", status: s.value }, `Moved ${n} leads to ${s.label}`)}>
              <span className={cn("size-2 rounded-full", s.dot)} /> {s.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <Popover open={followOpen} onOpenChange={setFollowOpen}>
        <PopoverTrigger asChild>
          <Button size="xs" variant="outline" disabled={busy}>
            <CalendarClock className="size-3" /> Follow up
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-60">
          <div className="grid gap-2">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            <div className="flex flex-wrap gap-1">
              {[1, 3, 7].map((d) => (
                <Button key={d} size="xs" variant="outline" onClick={() => setDate(addDaysISO(d))}>
                  +{d}d
                </Button>
              ))}
            </div>
            <div className="flex gap-2">
              <Button size="sm" className="flex-1" onClick={async () => (await bulk({ action: "follow_up", date }, `Follow up set for ${n} leads`)) && setFollowOpen(false)}>
                Set
              </Button>
              <Button size="sm" variant="ghost" onClick={async () => (await bulk({ action: "follow_up", date: null }, "Follow ups cleared")) && setFollowOpen(false)}>
                Clear
              </Button>
            </div>
          </div>
        </PopoverContent>
      </Popover>

      <Button
        size="xs"
        variant="outline"
        disabled={busy}
        onClick={async () => {
          try {
            await downloadPost("/api/leads/export", { ids });
          } catch (e) {
            toast.error((e as Error).message);
          }
        }}
      >
        <Download className="size-3" /> Export CSV
      </Button>

      <Button size="xs" variant="outline" disabled={busy} onClick={() => bulk({ action: "re_enrich" }, "Queued for enrichment")}>
        <Sparkles className="size-3" /> Re-enrich
      </Button>

      <Button size="xs" variant="outline" disabled={busy} onClick={() => bulk({ action: "re_qualify" }, "Queued for scoring. Click Qualify in the toolbar.")}>
        <Gauge className="size-3" /> Re-score
      </Button>

      <Button
        size="xs"
        variant="outline"
        disabled={busy}
        onClick={() => {
          const reason = prompt(`Mark ${n} leads as do not contact? Optional reason:`, "Not interested");
          if (reason !== null) bulk({ action: "dnc", reason: reason || undefined }, `${n} leads marked do not contact`);
        }}
      >
        <Ban className="size-3" /> Do not contact
      </Button>

      <Button size="xs" variant="outline" className="text-destructive hover:text-destructive" disabled={busy} onClick={() => setConfirmDelete(true)}>
        <Trash2 className="size-3" /> Delete
      </Button>

      <Button size="icon-xs" variant="ghost" className="ml-auto" onClick={onClear} aria-label="Clear selection">
        <X className="size-3.5" />
      </Button>

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {n} leads?</DialogTitle>
            <DialogDescription>Their notes and activity are deleted too. This cannot be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={async () => {
                if (await bulk({ action: "delete" }, `Deleted ${n} leads`)) {
                  setConfirmDelete(false);
                  onClear();
                }
              }}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
