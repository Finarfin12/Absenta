insert into public.app_settings(id, approval_mode, require_otp_public_balance, default_annual_quota)
values (1, 'parallel', true, 12.0) on conflict (id) do nothing;
