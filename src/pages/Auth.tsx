import { useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { BrandLogo } from "@/components/common/BrandLogo";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { readActiveBrandSnapshot, STORE_METADATA } from "@/config/brand";
import { toast } from "sonner";
import { KeyRound, Loader2, ShieldCheck } from "lucide-react";

export default function Auth() {
  const { user, signIn, signUpWithInviteKey, isConfigured } = useAuth();
  const [loading, setLoading] = useState(false);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [regName, setRegName] = useState("");
  const [regCompany, setRegCompany] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regGstin, setRegGstin] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [inviteKey, setInviteKey] = useState("");

  const brand = readActiveBrandSnapshot();
  const brandName = brand.store_name?.trim() || STORE_METADATA.appName;
  const brandLegalLine = brand.is_custom_scratch
    ? [brand.legal_name, brand.support_email || brand.website].filter(Boolean).join(" • ")
    : `${brand.legal_name || STORE_METADATA.legalName} • GSTIN ${STORE_METADATA.gstNumber}`;

  if (user) {
    return <Navigate to="/" replace />;
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const { error } = await signIn(email, password);
    setLoading(false);
    if (error) {
      toast.error(error.message);
    } else {
      toast.success(`Welcome back to ${brandName}`);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const { error } = await signUpWithInviteKey({
      email: regEmail,
      password: regPassword,
      full_name: regName,
      phone: regPhone,
      company_name: regCompany,
      gstin: regGstin,
      invite_key: inviteKey,
    });
    setLoading(false);
    if (error) {
      toast.error(error.message);
    } else {
      toast.success(`B2B Partner account created & connected to ${brandName}!`);
    }
  };

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center gap-2">
          <BrandLogo size="lg" badgeText={brand.badge_text ?? "GST & Network"} />
          {brandLegalLine && (
            <p className="text-xs text-muted-foreground max-w-sm">
              {brandLegalLine}
            </p>
          )}
        </div>

        {!isConfigured && (
          <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200">
            Service connection is not configured yet. Please contact your administrator.
          </div>
        )}

        <Card className="shadow-elevation-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-primary" />
              {brand.auth_heading?.trim() || "Biller & B2B Network Access"}
            </CardTitle>
            <CardDescription>
              {brand.auth_subheading?.trim() ||
                "Sign in with your account or register as a B2B Partner using an Invite Key."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Tabs defaultValue="login">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="login">Sign In</TabsTrigger>
                <TabsTrigger value="register">B2B Invite Signup</TabsTrigger>
              </TabsList>

              <TabsContent value="login">
                <form onSubmit={handleLogin} className="space-y-3.5 pt-2">
                  <div className="space-y-1">
                    <Label>Email</Label>
                    <Input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Enter your email"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Password</Label>
                    <Input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                    />
                  </div>
                  <Button type="submit" className="w-full" disabled={loading}>
                    {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                    Sign In
                  </Button>
                </form>
              </TabsContent>

              <TabsContent value="register">
                <form onSubmit={handleRegister} className="space-y-3 pt-2">
                  <div className="space-y-1">
                    <Label className="flex items-center gap-1">
                      <KeyRound className="w-3.5 h-3.5 text-primary" />
                      Admin Invite Key *
                    </Label>
                    <Input
                      required
                      value={inviteKey}
                      onChange={(e) => setInviteKey(e.target.value)}
                      placeholder="Enter admin invite key"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <Label>Full Name *</Label>
                      <Input required value={regName} onChange={(e) => setRegName(e.target.value)} placeholder="Your full name" />
                    </div>
                    <div className="space-y-1">
                      <Label>Phone *</Label>
                      <Input required value={regPhone} onChange={(e) => setRegPhone(e.target.value)} placeholder="10-digit mobile number" />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <Label>Company Name *</Label>
                      <Input required value={regCompany} onChange={(e) => setRegCompany(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <Label>GSTIN</Label>
                      <Input value={regGstin} onChange={(e) => setRegGstin(e.target.value.toUpperCase())} />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label>Email *</Label>
                    <Input type="email" required value={regEmail} onChange={(e) => setRegEmail(e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label>Password *</Label>
                    <Input type="password" required minLength={6} value={regPassword} onChange={(e) => setRegPassword(e.target.value)} />
                  </div>
                  <Button type="submit" className="w-full" disabled={loading}>
                    {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                    Create B2B Partner Account
                  </Button>
                </form>
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
