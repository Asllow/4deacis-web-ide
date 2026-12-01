import { ThemeToggle } from "@/shared";
import { LoginForm } from "@/features/auth";

export default function LoginPage() {
    return (
        <main className="relative flex min-h-screen items-center justify-center bg-[#f4f5f7] dark:bg-[#0b0c0e] font-sans transition-colors duration-150 px-4">
            <div className="absolute top-5 right-5">
                <ThemeToggle />
            </div>
            <LoginForm />
        </main>
    );
}
