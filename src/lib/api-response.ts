import { NextResponse } from "next/server";
import { ApiError } from "@/lib/auth";

export function handleApiError(err: unknown) {
  if (err instanceof ApiError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  if (err instanceof Error) {
    const isUnique = err.message.includes("Unique constraint");
    return NextResponse.json(
      { error: isUnique ? "A record with that name or number already exists." : err.message },
      { status: isUnique ? 409 : 400 }
    );
  }
  return NextResponse.json({ error: "Unexpected server error" }, { status: 500 });
}
