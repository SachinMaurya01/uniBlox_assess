import { Controller, Post, UseGuards, Get } from '@nestjs/common';
import { AdminApiKeyGuard } from '../../common/guards/admin-api-key.guard';
import { AdminService } from './admin.service';

@Controller('admin')
@UseGuards(AdminApiKeyGuard)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Post('coupons/generate')
  async generateCoupon() {
    return this.adminService.generateCoupon();
  }

  @Get('reports/summary')
  async getSummary() {
    return this.adminService.getSummary();
  }
}
