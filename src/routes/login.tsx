import { createFileRoute, Link } from "@tanstack/react-router";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";

export const Route = createFileRoute("/login")({
  head: () => ({ meta: [{ title: "Sign in — OpsPilot" }, { name: "description", content: "Sign in to your OpsPilot workspace." }] }),
  component: Login,
});

function Login() {
  return (
    <div className="min-h-screen grid md:grid-cols-2">
      <div className="flex items-center justify-center p-8">
        <div className="w-full max-w-sm">
          <Link to="/"><Logo /></Link>
          <div className="mt-10">
            <h1 className="font-display text-2xl font-semibold tracking-tight">Welcome back</h1>
            <p className="text-sm text-muted-foreground mt-1">Sign in to your workspace to continue.</p>
          </div>
          <div className="mt-8 space-y-4">
            <Button variant="outline" className="w-full h-10 gap-2"><span className="text-[15px]">G</span> Continue with Google</Button>
            <div className="flex items-center gap-3">
              <Separator className="flex-1" /><span className="text-[11px] uppercase text-muted-foreground tracking-widest">or</span><Separator className="flex-1" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="e">Work email</Label>
              <Input id="e" type="email" placeholder="you@company.com" defaultValue="khaled@northstar.co" />
            </div>
            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <Label htmlFor="p">Password</Label>
                <a className="text-xs text-muted-foreground hover:text-foreground">Forgot?</a>
              </div>
              <Input id="p" type="password" placeholder="••••••••" defaultValue="demopassword" />
            </div>
            <Link to="/app"><Button className="w-full h-10">Sign in</Button></Link>
            <p className="text-xs text-center text-muted-foreground">Don't have an account? <Link to="/signup" className="text-foreground hover:underline">Create one</Link></p>
          </div>
        </div>
      </div>
      <div className="hidden md:block relative border-l border-border bg-surface overflow-hidden">
        <div className="absolute inset-0 grid-fade opacity-50" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-96 w-96 rounded-full bg-primary/20 blur-3xl" />
        <div className="relative h-full flex items-center justify-center p-12">
          <blockquote className="max-w-md">
            <p className="font-display text-2xl font-medium leading-snug">"OpsPilot cut our first response time by 62% in the first month. The AI + human collaboration model is exactly what we needed."</p>
            <footer className="mt-6 text-sm text-muted-foreground">— Sarah Whitmore, VP Support at Northstar Commerce</footer>
          </blockquote>
        </div>
      </div>
    </div>
  );
}
