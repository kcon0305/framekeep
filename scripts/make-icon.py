from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
root = Path(__file__).resolve().parent.parent
(root / 'build').mkdir(exist_ok=True)
image = Image.new('RGBA', (256, 256), (0, 0, 0, 0))
draw = ImageDraw.Draw(image)
draw.rounded_rectangle((12, 12, 244, 244), radius=52, fill='#adf0cb')
font = ImageFont.truetype('C:/Windows/Fonts/segoeuib.ttf', 180)
draw.text((64, 18), 'F', font=font, fill='#163722')
draw.rectangle((170, 178, 200, 208), fill='#163722')
image.save(root / 'src' / 'icon.png')
image.save(root / 'build' / 'icon.ico', sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
