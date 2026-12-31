import NextAuth from "next-auth";

import { authOptions } from "@/lib/auth";

// NextAuth v4 App Router handler. Export the same handler for both methods
// so NextAuth receives the native Web Request directly.
const handler = NextAuth(authOptions);

export { handler as GET, handler as POST };
