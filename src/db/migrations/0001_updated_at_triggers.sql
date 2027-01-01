CREATE OR REPLACE FUNCTION public.tg_set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS profiles_updated_at ON public.profiles;--> statement-breakpoint
CREATE TRIGGER profiles_updated_at
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();--> statement-breakpoint

DROP TRIGGER IF EXISTS chat_sessions_updated_at ON public.chat_sessions;--> statement-breakpoint
CREATE TRIGGER chat_sessions_updated_at
BEFORE UPDATE ON public.chat_sessions
FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();--> statement-breakpoint

DROP TRIGGER IF EXISTS appointments_updated_at ON public.appointments;--> statement-breakpoint
CREATE TRIGGER appointments_updated_at
BEFORE UPDATE ON public.appointments
FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
