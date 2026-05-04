FROM node:18
WORKDIR /app
COPY app.js .
RUN npm init -y && npm install mysql2
CMD ["node", "app.js"]
