import nodemailer from "nodemailer";

const MADAGASCAR_TZ = "Indian/Antananarivo";

function getBaseUrl(): string {
  const envUrl = process.env["FRONTEND_URL"] ?? "https://sooatel.141-94-71-35.nip.io";
  const trimmed = envUrl.trim().replace(/\/+$/, "");
  return trimmed.endsWith("/login") ? trimmed.slice(0, -6) : trimmed;
}

function formatDate(date: Date, zone: string): string {
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: zone,
    dateStyle: "full",
    timeStyle: "short",
  }).format(date);
}

const transporter = nodemailer.createTransport({
  host: process.env["SMTP_HOST"] ?? "smtp.gmail.com",
  port: Number(process.env["SMTP_PORT"] ?? 587),
  secure: false,
  auth: {
    user: process.env["SMTP_USER"],
    pass: process.env["SMTP_PASS"],
  },
});

export const MailerService = {
  sendPasswordReset: async (
    to: string,
    key: string,
    username: string,
    expiresAt?: Date,
  ): Promise<void> => {
    const zone = process.env["TZ"] ?? MADAGASCAR_TZ;
    const base = getBaseUrl();
    const resetLink = `${base}/login?key=${key}&username=${encodeURIComponent(username)}`;

    const now = new Date();
    const sentAt = formatDate(now, zone);
    const expireTime = expiresAt ?? new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const validUntil = formatDate(expireTime, zone);

    await transporter.sendMail({
      from: process.env["SMTP_FROM"] ?? "noreply@sooatel.com",
      to,
      date: now,
      subject: "Réinitialisation de votre mot de passe — Sooatel",
      html: `
        <div style="font-family: sans-serif; max-width: 520px; padding: 32px; border: 1px solid #e2e8f0; border-radius: 12px; margin-left: 0; text-align: left;">
          <h2 style="color: #223c56; margin-bottom: 8px;">Réinitialisation du mot de passe</h2>
          <p style="color: #64748b;">Bonjour <strong>${username}</strong>,</p>
          <p style="color: #64748b;">
            Vous avez demandé la réinitialisation de votre mot de passe le <strong>${sentAt}</strong> (heure locale).
          </p>
          <p style="color: #64748b;">
            Cliquez sur le bouton ci-dessous pour continuer. Ce lien est valable jusqu'au <strong>${validUntil}</strong>.
          </p>
          <a href="${resetLink}"
             style="display: inline-block; margin: 24px 0; padding: 12px 28px; background: #223c56; color: white;
                    text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 15px;">
            Réinitialiser mon mot de passe
          </a>
          <p style="color: #94a3b8; font-size: 13px;">
            Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br/>
            <a href="${resetLink}" style="color: #2563eb; word-break: break-all;">${resetLink}</a>
          </p>
          <p style="color: #94a3b8; font-size: 13px;">
            Si vous n'êtes pas à l'origine de cette demande, ignorez cet email.
          </p>
          <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
          <p style="color: #cbd5e1; font-size: 12px;">Sooatel Hôtel — Système de gestion</p>
        </div>
      `,
    });
  },
};
