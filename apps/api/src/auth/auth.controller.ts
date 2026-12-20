import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../common/zod.js';
import { AuthService } from './auth.service.js';
import { CurrentUser, JwtAuthGuard, type AuthenticatedUser } from './auth.guards.js';

const registerSchema = z.object({
  email: z.email(),
  password: z.string().min(8, 'password must be at least 8 characters'),
  phone: z.string().min(7).optional(),
});

const loginSchema = z.object({
  email: z.email(),
  password: z.string().min(1, 'password is required'),
});

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  register(@Body() body: unknown) {
    return this.auth.register(parseBody(registerSchema, body));
  }

  @Post('login')
  login(@Body() body: unknown) {
    return this.auth.login(parseBody(loginSchema, body));
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.me(user.sub);
  }
}
