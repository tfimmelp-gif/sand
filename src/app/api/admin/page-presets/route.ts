import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { noStoreJson } from "@/lib/no-store";
import { ensureDefaultPagePresets } from "@/lib/page-presets";
import { extractPresetZip } from "@/lib/preset-package";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function GET() {
  const session = await getServerSession(authOptions);

  if (!session || session.user.role !== "SUPER_ADMIN") {
    return new NextResponse("Forbidden", { status: 403 });
  }

  await ensureDefaultPagePresets();

  const presets = await prisma.linkPagePreset.findMany({
    orderBy: { key: "asc" },
    include: {
      files: {
        orderBy: { filePath: "asc" },
      },
    },
  });

  return noStoreJson(presets);
}

export async function PUT(req: Request) {
  const session = await getServerSession(authOptions);

  if (!session || session.user.role !== "SUPER_ADMIN") {
    return new NextResponse("Forbidden", { status: 403 });
  }

  const { key, name, description, htmlContent, files } = (await req.json()) as {
    key?: string;
    name?: string;
    description?: string;
    htmlContent?: string;
    files?: Array<{
      filePath: string;
      contentType: string;
      content: string;
      contentEncoding?: string;
    }>;
  };

  if (!key || !(await prisma.linkPagePreset.findUnique({ where: { key }, select: { key: true } })) || !name || !description || !htmlContent) {
    return NextResponse.json({ error: "Preset key, name, description, and HTML content are required." }, { status: 400 });
  }

  const preset = await prisma.linkPagePreset.update({
    where: { key },
    data: {
      name,
      description,
      htmlContent,
      files: {
        upsert: (files ?? []).map((file) => ({
          where: {
            presetKey_filePath: {
              presetKey: key,
              filePath: file.filePath,
            },
          },
          update: {
            contentType: file.contentType,
            content: file.content,
            contentEncoding: file.contentEncoding ?? "utf8",
          },
          create: {
            filePath: file.filePath,
            contentType: file.contentType,
            content: file.content,
            contentEncoding: file.contentEncoding ?? "utf8",
          },
        })),
      },
    },
    include: {
      files: {
        orderBy: { filePath: "asc" },
      },
    },
  });

  return NextResponse.json(preset);
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);

  if (!session || session.user.role !== "SUPER_ADMIN") {
    return new NextResponse("Forbidden", { status: 403 });
  }

  await ensureDefaultPagePresets();

  if (req.headers.get("content-type")?.includes("application/json")) {
    const { key, name, description } = await req.json() as { key?: string; name?: string; description?: string };
    if (!key || !/^[a-z0-9][a-z0-9-]{1,47}$/.test(key) || !name?.trim() || !description?.trim()) {
      return NextResponse.json({ error: "Enter a name, description, and lowercase key (letters, numbers, and hyphens)." }, { status: 400 });
    }
    if (await prisma.linkPagePreset.findUnique({ where: { key } })) return NextResponse.json({ error: "Preset key already exists." }, { status: 409 });
    const preset = await prisma.linkPagePreset.create({ data: {
      key, name: name.trim(), description: description.trim(), folderPath: key,
      htmlContent: '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="./styles.css"><title>Welcome</title></head><body><main><h1>Welcome</h1><p>Your page is ready to customize.</p><a href="{{destinationUrl}}">Continue</a></main></body></html>',
      files: { create: { filePath: "styles.css", contentType: "text/css; charset=utf-8", content: 'body{font-family:Arial,sans-serif;background:#eef2ff;color:#172554;display:grid;place-items:center;min-height:100vh;margin:0}main{background:white;border-radius:16px;padding:40px;box-shadow:0 16px 40px #1e293b22}a{display:inline-block;background:#2563eb;color:white;padding:12px 20px;border-radius:8px;text-decoration:none}' } },
    }, include: { files: true } });
    return NextResponse.json(preset, { status: 201 });
  }

  const formData = await req.formData();
  const key = String(formData.get("key") ?? "");
  const name = String(formData.get("name") ?? "");
  const description = String(formData.get("description") ?? "");
  const archive = formData.get("archive");

  if (!key || !(await prisma.linkPagePreset.findUnique({ where: { key }, select: { key: true } }))) {
    return NextResponse.json({ error: "Choose one of the available presets." }, { status: 400 });
  }

  if (!(archive instanceof File)) {
    return NextResponse.json({ error: "Upload a .zip preset package." }, { status: 400 });
  }

  if (!archive.name.toLowerCase().endsWith(".zip")) {
    return NextResponse.json({ error: "Preset package must be a .zip file." }, { status: 400 });
  }

  try {
    const files = extractPresetZip(Buffer.from(await archive.arrayBuffer()));
    const indexFile = files.find((file) => file.filePath === "index.html");
    const folderFiles = files.filter((file) => file.filePath !== "index.html");

    if (!indexFile) {
      return NextResponse.json({ error: "Preset ZIP must include index.html." }, { status: 400 });
    }

    const preset = await prisma.$transaction(async (tx) => {
      await tx.linkPagePresetFile.deleteMany({ where: { presetKey: key } });

      return tx.linkPagePreset.update({
        where: { key },
        data: {
          name: name.trim() || undefined,
          description: description.trim() || undefined,
          htmlContent: indexFile.content,
          files: {
            create: folderFiles.map((file) => ({
              filePath: file.filePath,
              contentType: file.contentType,
              content: file.content,
              contentEncoding: file.contentEncoding,
            })),
          },
        },
        include: {
          files: {
            orderBy: { filePath: "asc" },
          },
        },
      });
    });

    return NextResponse.json(preset);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to process preset ZIP." },
      { status: 400 },
    );
  }
}
