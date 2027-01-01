import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, JwtAuthGuard, RequirePermission } from '../auth/auth.guard';
import { CrmAuthUser } from '../common/visibility.util';
import { ContactsService } from './contacts.service';

@UseGuards(JwtAuthGuard)
@Controller('contacts')
export class ContactsController {
  constructor(private readonly contacts: ContactsService) {}

  @RequirePermission('people', 'VIEW')
  @Get()
  list(@CurrentUser() user: CrmAuthUser, @Query() query: Record<string, string>) {
    return this.contacts.list(user, query);
  }

  @RequirePermission('people', 'VIEW')
  @Get('check-duplicate')
  checkDuplicate(
    @CurrentUser() user: CrmAuthUser,
    @Query('name') name?: string,
    @Query('email') email?: string,
    @Query('division') division?: string,
  ) {
    return this.contacts.checkDuplicate(
      user,
      name || '',
      email || '',
      division ? Number(division) : undefined,
    );
  }

  @RequirePermission('people', 'EDIT')
  @Post()
  create(@CurrentUser() user: CrmAuthUser, @Body() body: any) {
    return this.contacts.create(user, body);
  }

  @RequirePermission('people', 'EDIT')
  @Patch(':id')
  update(@CurrentUser() user: CrmAuthUser, @Param('id') id: string, @Body() body: any) {
    return this.contacts.update(user, Number(id), body);
  }

  @RequirePermission('people', 'FULL')
  @Delete(':id')
  remove(@CurrentUser() user: CrmAuthUser, @Param('id') id: string) {
    return this.contacts.softDelete(user, Number(id));
  }
}
