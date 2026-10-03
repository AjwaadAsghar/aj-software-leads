import { NextResponse } from "next/server";
import { z } from "zod";
import { parseJson, requireUser, route } from "@/lib/api";
import { extractLeadsFromText } from "@/lib/ai";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Extract leads from one chunk of pasted text. The client splits long text
 * into chunks and calls this once per chunk, so no request runs too long.
 * Nothing is saved here; the user reviews a preview first.
 */
const Body = z.object({
  text: z.string().min(1).max(30000),
  defaultType: z.string().max(100).nullable().optional(),
  location: z.string().max(120).nullable().optional(),
  sourceHint: z.string().max(200).optional(),
});

export const POST = route(async (req: Request) => {
  await requireUser();
  const body = await parseJson(req, Body);
  const leads = await extractLeadsFromText(body.text, {
    sourceDescription: body.sourceHint || "Text pasted by the user (group posts, member list, chat export or a copied web page)",
    defaultType: body.defaultType ?? null,
    location: body.location ?? null,
  });
  return NextResponse.json({ leads });
});
